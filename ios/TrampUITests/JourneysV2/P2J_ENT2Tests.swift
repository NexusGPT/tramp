import XCTest

/// ENT-2 of docs/JOURNEYS.md: Camille matches an invoice paid in dollars. Aurore paid Cloudline Software Inc.
/// €222.38 on 3 Nov, $240.00 in the original currency. iPhone steps ENT-2.1, 2.2 and 2.3.
final class P2J_ENT2Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func openCloudline(_ app: XCUIApplication) {
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Cloudline Software Inc.", "€222.38"], "Cloudline row")
        V2.screen(app, "payment.screen", "Payment camera")
    }

    /// P2J-034 · ENT-2.1 · To do · opens the app.
    func test_P2J_034_ENT_2_1() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        // Sees: Cloudline Software Inc. €222.38, paid 3 Nov, 14 days, with a globe and "$240.00"
        let r = V2.row(app, "todo.row", containingAll: ["Cloudline Software Inc.", "€222.38", "3 Nov", "$240.00"])
        V2.wait(r, "Home: Cloudline row with its original amount")
        V2.expectContains(r, "14 days", "Home: Cloudline row, 14 days")
        V2.shot(app, "ENT-2.1 Home", in: self)
        // Does: taps it · Visible result: the payment opens
        V2.tap(r, "Home: Cloudline row")
        V2.screen(app, "payment.screen", "Payment camera")
        V2.expectText(V2.el(app, "payment.card.supplier"), "Cloudline Software Inc.", "Payment card: supplier")
        V2.shot(app, "ENT-2.1 result", in: self)
    }

    /// P2J-035 · ENT-2.2 · 4.7 Payment additions, on version 1's Payment camera · To do › the item.
    func test_P2J_035_ENT_2_2() {
        let app = V2.launch(.camille, camera: "cloudline-invoice-cl88214")
        openCloudline(app)
        // Sees: the card shows €222.38 and "$240.00 original"
        V2.expectText(V2.el(app, "payment.card.amount"), "€222.38", "Payment card: amount")
        V2.expectContains(V2.el(app, "payment.card.originalAmount"), "$240.00 original", "Payment card: original amount")
        V2.shot(app, "ENT-2.2 camera", in: self)
        // Does: takes the photo of invoice CL-88214 · Visible result: the photo is read
        V2.tap(V2.el(app, "payment.shutter"), "Payment: shutter")
        V2.screen(app, "check.screen", "Check the document (the photo read)")
        V2.expectContains(V2.el(app, "check.detail.reference"), "CL-88214", "Check: reference read from the photo")
        V2.shot(app, "ENT-2.2 result", in: self)
    }

    /// P2J-036 · ENT-2.3 · Check the document, currency line · the shutter. Its way in is ENT-2.2's photo,
    /// so it replays it from ENT-2.2's seed (P2J-STEPS.tsv).
    func test_P2J_036_ENT_2_3() {
        let app = V2.launch(.camille, camera: "cloudline-invoice-cl88214")
        openCloudline(app)
        V2.tap(V2.el(app, "payment.shutter"), "Payment: shutter")
        V2.screen(app, "check.screen", "Check the document")
        // Sees: four details: total $240.00 equals the original $240.00, supplier, date within the window, reference
        V2.expectContains(V2.el(app, "check.summary"), "4 of 4 details match", "Check: summary")
        V2.expectText(V2.el(app, "check.detail.total"), "$240.00", "Check: total read, in dollars")
        V2.expectContains(V2.el(app, "check.currency"), "$240.00", "Check: the currency line, original amount")
        V2.expectContains(V2.el(app, "check.detail.supplier"), "Cloudline", "Check: supplier read")
        V2.wait(V2.el(app, "check.detail.date"), "Check: date read")
        V2.expectContains(V2.el(app, "check.detail.reference"), "CL-88214", "Check: reference read")
        V2.shot(app, "ENT-2.3 check", in: self)
        // Does: taps Match and close · Visible result: the payment is closed
        V2.tap(V2.el(app, "check.matchAndClose"), "Check: Match and close")
        V2.tap(V2.el(app, "nav.todo"), "Navigation: Home")
        V2.home(app, "Camille, after the match")
        V2.expectGone(V2.row(app, "todo.row", containing: "Cloudline"),
                      control: V2.row(app, "todo.row", containing: "Garage Nordique"),
                      "Home: the Cloudline payment is closed")
        V2.shot(app, "ENT-2.3 result", in: self)
    }
}
