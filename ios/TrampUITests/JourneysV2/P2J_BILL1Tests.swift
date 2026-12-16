import XCTest

/// BILL-1 of docs/JOURNEYS.md: Delvaux mails bill DT-2026-121 of €412.00; Camille submits it on the web,
/// Marc approves it on the iPhone. The one iPhone step is BILL-1.4.
final class P2J_BILL1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-020 · BILL-1.4 · 4.2 Bill (iPhone) · notice › "DT-2026-121 waits for you." sent at BILL-1.3.
    func test_P2J_020_BILL_1_4() {
        let app = V2.launch(.marc, arrival: .newestNotice)
        V2.screen(app, "bill.screen", "Bill screen (from the notice)")
        // Sees: the bill and its two lines
        V2.expectContains(V2.el(app, "bill.supplier"), "Delvaux", "Bill: supplier")
        V2.expectContains(V2.el(app, "bill.number"), "DT-2026-121", "Bill: number")
        V2.expectText(V2.el(app, "bill.amount"), "€412.00", "Bill: amount")
        V2.wait(app.descendants(matching: .any).matching(identifier: "bill.line").element(boundBy: 1), "Bill: a second line")
        XCTAssertEqual(V2.count(app, "bill.line"), 2, "Bill: exactly two lines")
        V2.expectGone(V2.el(app, "bill.pay"), control: V2.el(app, "bill.approve"), "Bill: no Pay before Marc approves")
        V2.shot(app, "BILL-1.4 bill", in: self)
        // Does: approves · Visible result: under €500 the bill moves to to_pay
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Marc)")
        V2.expectValue(V2.el(app, "bill.stage"), "to_pay", "Bill: stage after the only approval")
        V2.wait(V2.el(app, "bill.pay"), "Bill: Pay offered once the bill is to pay")
        V2.shot(app, "BILL-1.4 result", in: self)
    }
}
