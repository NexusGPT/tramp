import XCTest

/// APR-1 of docs/JOURNEYS.md: the Delvaux bill (€1,633.46), two approvers, phone then web.
/// iPhone steps APR-1.1 and APR-1.2; APR-1.3 and APR-1.4 (Marc) are web.
final class P2J_APR1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func openApprovals(_ app: XCUIApplication) {
        V2.home(app, "Camille")
        V2.tap(V2.el(app, "todo.card.toApprove"), "Home: To approve")
        V2.screen(app, "approvals.screen", "Approvals screen")
    }

    private func delvauxRow(_ app: XCUIApplication) -> XCUIElement {
        V2.row(app, "approvals.row", containingAll: ["Delvaux Transport & Logistique BVBA", "€1,633.46"])
    }

    /// P2J-028 · APR-1.1 · I1 Approvals · To do › To approve.
    func test_P2J_028_APR_1_1() {
        let app = V2.launch(.camille)
        openApprovals(app)
        // Sees: Delvaux Transport & Logistique BVBA, €1,633.46, step 1 of 2
        let r = delvauxRow(app)
        V2.expectContains(r, "1 of 2", "Approvals: Delvaux at step 1 of 2")
        V2.shot(app, "APR-1.1 Approvals", in: self)
        // Does: taps it · Visible result: Approve opens
        V2.tap(r, "Approvals: Delvaux row")
        V2.screen(app, "approve.screen", "Approve screen")
        V2.expectContains(V2.el(app, "approve.subject"), "Delvaux Transport & Logistique BVBA", "Approve: the bill")
        V2.shot(app, "APR-1.1 result", in: self)
    }

    /// P2J-029 · APR-1.2 · I2 Approve · Approvals › the row.
    func test_P2J_029_APR_1_2() {
        let app = V2.launch(.camille)
        openApprovals(app)
        V2.tap(delvauxRow(app), "Approvals: Delvaux row")
        V2.screen(app, "approve.screen", "Approve screen")
        // Sees: the invoice; the "New bank account" warning; the steps "Camille, then Marc · bills of €500 and more"
        V2.wait(V2.el(app, "approve.document"), "Approve: the invoice")
        V2.expectContains(V2.el(app, "approve.warning.newBankAccount"), "New bank account", "Approve: warning")
        V2.expectContains(V2.el(app, "approve.step.1"), "Camille", "Approve: step 1 is Camille's")
        V2.expectContainsAll(V2.el(app, "approve.step.2"), ["Marc", "€500 and more"], "Approve: step 2, Marc for €500 and more")
        V2.shot(app, "APR-1.2 Approve", in: self)
        // Does: calls the supplier (outside tramp); taps Approve · Visible result: step 1 done
        V2.tap(V2.el(app, "approve.approve"), "Approve: Approve (Camille)")
        V2.expectValue(V2.el(app, "approve.step.1"), "done", "Approve: step 1")
        V2.expectGone(V2.el(app, "approve.pay"), control: V2.el(app, "approve.step.2"), "Approve: no Pay before Marc's step")
        V2.shot(app, "APR-1.2 result", in: self)
    }
}
