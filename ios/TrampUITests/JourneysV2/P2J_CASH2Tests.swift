import XCTest

/// CASH-2 of docs/JOURNEYS.md: Marc prepares a top-up of €6,012.91 from Lumen to Aurore; Camille approves it.
/// The one iPhone step is CASH-2.3; the other steps are web.
final class P2J_CASH2Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-014 · CASH-2.3 · I2 Approve · notice › sent at CASH-2.2.
    func test_P2J_014_CASH_2_3() {
        let app = V2.launch(.camille, arrival: .newestNotice)
        V2.screen(app, "approve.screen", "Approve screen (from the notice)")
        // Sees: the transfer, both accounts, the reason
        V2.expectText(V2.el(app, "approve.amount"), "€6,012.91", "Approve: transfer amount")
        V2.expectContains(V2.el(app, "approve.from"), "Lumen", "Approve: from Lumen's account")
        V2.expectContains(V2.el(app, "approve.to"), "Aurore", "Approve: to Aurore's account")
        let reason = V2.wait(V2.el(app, "approve.reason"), "Approve: the reason")
        XCTAssertFalse(Journey.text(reason).isEmpty, "Approve: the reason has words")
        V2.shot(app, "CASH-2.3 Approve", in: self)
        // Does: taps Approve · Visible result: the item leaves her list
        V2.tap(V2.el(app, "approve.approve"), "Approve: Approve")
        V2.screen(app, "approvals.screen", "Approvals list after Approve")
        V2.expectGone(V2.row(app, "approvals.row", containing: "€6,012.91"),
                      control: V2.row(app, "approvals.row", containing: "Delvaux"),
                      "Approvals: the top-up left Camille's list")
        V2.shot(app, "CASH-2.3 result", in: self)
    }
}
