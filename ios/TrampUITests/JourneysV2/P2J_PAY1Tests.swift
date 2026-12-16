import XCTest

/// PAY-1 of docs/JOURNEYS.md: a purchase paid back. Inès Lambert paid Brico Namur €46.80 on 12 Nov.
/// iPhone steps PAY-1.1, 1.2, 1.3 and 1.6; PAY-1.4 (the batch) is web, PAY-1.5 is Marc's own bank.
final class P2J_PAY1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// Home › Pay-backs: the way in to My pay-backs ("opens the app, then Pay-backs"; JOURNEYS-V2-PHONE.md, ruling 1).
    private func openMyPayBacks(_ app: XCUIApplication) {
        V2.home(app, "Inès")
        V2.tap(V2.el(app, "todo.action.payBacks"), "Home: Pay-backs")
        V2.screen(app, "paybacks.screen", "My pay-backs screen")
    }

    /// P2J-005 · PAY-1.1 · 4.1 My pay-backs · opens the app.
    func test_P2J_005_PAY_1_1() {
        let app = V2.launch(.ines)
        openMyPayBacks(app)
        // Sees: "No pay-backs yet"
        V2.expectContains(V2.el(app, "paybacks.empty"), "No pay-backs yet", "My pay-backs: empty state")
        V2.shot(app, "PAY-1.1 My pay-backs", in: self)
        // Does: taps New pay-back, then Purchase · Visible result: New pay-back opens
        V2.tap(V2.el(app, "paybacks.new"), "My pay-backs: New pay-back")
        V2.tap(V2.el(app, "paybacks.new.purchase"), "New pay-back: Purchase")
        V2.screen(app, "newpayback.screen", "New pay-back screen")
        V2.wait(V2.el(app, "newpayback.shutter"), "New pay-back: camera shutter")
        V2.shot(app, "PAY-1.1 result", in: self)
    }

    /// P2J-006 · PAY-1.2 · 4.2 New pay-back, purchase · My pay-backs › New pay-back, Purchase.
    func test_P2J_006_PAY_1_2() {
        let app = V2.launch(.ines, camera: "brico-namur-receipt")
        openMyPayBacks(app)
        V2.tap(V2.el(app, "paybacks.new"), "My pay-backs: New pay-back")
        V2.tap(V2.el(app, "paybacks.new.purchase"), "New pay-back: Purchase")
        V2.screen(app, "newpayback.screen", "New pay-back screen")
        // Does: takes the photo · Sees: the AI reads Brico Namur, €46.80, 12 Nov 2026, a VAT 21% line
        V2.tap(V2.el(app, "newpayback.shutter"), "New pay-back: shutter")
        V2.expectText(V2.el(app, "newpayback.read.supplier"), "Brico Namur", "New pay-back: read supplier")
        V2.expectText(V2.el(app, "newpayback.read.total"), "€46.80", "New pay-back: read total")
        V2.expectContains(V2.el(app, "newpayback.read.date"), "12 Nov", "New pay-back: read date")
        V2.expectContains(V2.el(app, "newpayback.read.vat"), "21%", "New pay-back: VAT 21% line")
        V2.shot(app, "PAY-1.2 read", in: self)
        // Does: picks account "Small equipment"; submits
        V2.tap(V2.el(app, "newpayback.account"), "New pay-back: account")
        V2.tap(V2.row(app, "newpayback.account.option", containing: "Small equipment"), "Account: Small equipment")
        V2.expectContains(V2.el(app, "newpayback.account"), "Small equipment", "New pay-back: account picked")
        V2.tap(V2.el(app, "newpayback.submit"), "New pay-back: Submit")
        // Visible result: the pay-back in state pending
        let mine = V2.row(app, "paybacks.row", containingAll: ["Brico Namur", "€46.80"])
        V2.expectValue(mine, "pending", "My pay-backs: the new pay-back")
        V2.shot(app, "PAY-1.2 result", in: self)
    }

    /// P2J-007 · PAY-1.3 · To do (Camille) · notice › sent at PAY-1.2.
    func test_P2J_007_PAY_1_3() {
        let app = V2.launch(.camille, arrival: .newestNotice)
        V2.home(app, "Camille")
        // Sees: one pay-back from Inès, €46.80, policy ok
        let payBack = V2.row(app, "todo.row", containingAll: ["Inès", "€46.80"])
        V2.wait(payBack, "Home: Inès's pay-back row")
        V2.expectEqualCount(app, "todo.row", containingAll: ["Inès", "€46.80"], 1, "Home: one pay-back from Inès")
        V2.shot(app, "PAY-1.3 Home", in: self)
        // Does: taps Approve · Visible result: the row leaves her To do
        V2.tap(V2.row(app, "todo.row.approve", containing: "Inès"), "Home: Approve Inès's pay-back")
        V2.expectGone(payBack, control: V2.row(app, "todo.row", containing: "Garage Nordique"),
                      "Home: Inès's pay-back left Camille's To do")
        V2.shot(app, "PAY-1.3 result", in: self)
    }

    /// P2J-008 · PAY-1.6 · 4.8 One pay-back · To do › the pay-back row.
    func test_P2J_008_PAY_1_6() {
        let app = V2.launch(.ines)
        V2.home(app, "Inès")
        V2.openHomeRow(app, ["Brico Namur", "€46.80"], "her pay-back row")
        V2.screen(app, "payback.screen", "One pay-back screen")
        // Sees: the outgoing movement of €46.80 matches; "Paid on 18 Nov" · Visible result: "Paid on 18 Nov"
        V2.expectContains(V2.el(app, "payback.movement"), "€46.80", "One pay-back: the matching outgoing movement")
        V2.expectContains(V2.el(app, "payback.state"), "Paid on 18 Nov", "One pay-back: paid line")
        V2.expectValue(V2.el(app, "payback.state"), "paid", "One pay-back: state")
        V2.shot(app, "PAY-1.6 result", in: self)
    }
}
