import XCTest

/// PUR-2 of docs/JOURNEYS.md: 40 boxes of gloves of PO LUM-PO-0007 arrive at Lumen; Julie records them.
/// iPhone steps PUR-2.1 and PUR-2.2; PUR-2.3 and PUR-2.4 (the bill's purchase order block) are web.
final class P2J_PUR2Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-024 · PUR-2.1 · To do (Julie) · opens the app.
    func test_P2J_024_PUR_2_1() {
        let app = V2.launch(.julie)
        V2.home(app, "Julie")
        // Sees: "Record a delivery: Hygiena Pro, LUM-PO-0007"
        let r = V2.row(app, "todo.row", containingAll: ["Record a delivery", "Hygiena Pro", "LUM-PO-0007"])
        V2.wait(r, "Home: Record a delivery row")
        V2.expectValue(r, "record_delivery", "Home: the row's kind")
        V2.shot(app, "PUR-2.1 Home", in: self)
        // Does: taps the row · Visible result: Record a delivery opens
        V2.tap(r, "Home: Record a delivery row")
        V2.screen(app, "delivery.screen", "Record a delivery screen")
        V2.expectContains(V2.el(app, "delivery.order"), "LUM-PO-0007", "Record a delivery: the purchase order")
        V2.shot(app, "PUR-2.1 result", in: self)
    }

    /// P2J-025 · PUR-2.2 · 4.10 Record a delivery · To do › the row.
    func test_P2J_025_PUR_2_2() {
        let app = V2.launch(.julie, camera: "hygiena-delivery-note")
        V2.home(app, "Julie")
        V2.openHomeRow(app, ["Record a delivery", "LUM-PO-0007"], "Record a delivery row")
        V2.screen(app, "delivery.screen", "Record a delivery screen")
        // Sees: 40 boxes ordered, 0 received
        V2.expectText(V2.el(app, "delivery.ordered"), "40", "Record a delivery: ordered")
        V2.expectText(V2.el(app, "delivery.receivedBefore"), "0", "Record a delivery: received so far")
        V2.shot(app, "PUR-2.2 delivery", in: self)
        // Does: types 40; photographs the delivery note; saves
        V2.type(V2.el(app, "delivery.quantity"), "40", "Record a delivery: quantity received")
        V2.tap(V2.el(app, "delivery.photo"), "Record a delivery: photograph the delivery note")
        V2.tap(V2.el(app, "delivery.shutter"), "Delivery note: shutter")
        V2.wait(V2.el(app, "delivery.notePhoto"), "Record a delivery: the delivery note attached")
        V2.tap(V2.el(app, "delivery.save"), "Record a delivery: Save")
        // Visible result: PO "Fully received"
        V2.expectContains(V2.el(app, "delivery.orderState"), "Fully received", "Record a delivery: purchase order state")
        V2.shot(app, "PUR-2.2 result", in: self)
    }
}
