import XCTest

/// SEC-1 of docs/JOURNEYS.md: Marc invites Inès with a manager and a limited scope.
/// The one iPhone step is SEC-1.5: Camille sees Inès's pay-back as her manager.
final class P2J_SEC1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-030 · SEC-1.5 · 4.8 One pay-back · To do › Inès's pay-back row (lead's ruling, Q24).
    func test_P2J_030_SEC_1_5() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Inès", "€46.80"], "Inès's pay-back row")
        // Sees: Inès's pay-back, shown to her as Inès's manager · Visible result: the pay-back
        V2.screen(app, "payback.screen", "One pay-back screen")
        V2.expectContains(V2.el(app, "payback.person"), "Inès Lambert", "One pay-back: whose pay-back")
        V2.expectText(V2.el(app, "payback.amount"), "€46.80", "One pay-back: amount")
        V2.expectContains(V2.el(app, "payback.supplier"), "Brico Namur", "One pay-back: supplier")
        V2.shot(app, "SEC-1.5 result", in: self)
    }
}
