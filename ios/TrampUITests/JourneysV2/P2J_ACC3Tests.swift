import XCTest

/// ACC-3 of docs/JOURNEYS.md: Camille splits the Garage Nordique payment (€1,731.40) between Aurore and Lumen.
/// iPhone steps ACC-3.1 and ACC-3.2; ACC-3.3 and ACC-3.4 (Marc corrects the AI) are web.
final class P2J_ACC3Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// v1 J1 steps 1 to 3: Home › Garage Nordique › shutter › Match and close. This is ACC-3.1's way in
    /// ("Check the document › Match and close, as in v1 J1 step 3"), so its seed is the base seed of 17 Nov.
    private func matchGarageNordique(_ app: XCUIApplication) {
        V2.home(app, "Camille")
        Journey.openGarageNordiquePayment(app)
        V2.tap(V2.el(app, "payment.shutter"), "Payment: shutter")
        V2.screen(app, "check.screen", "Check the document screen")
        V2.expectContains(V2.el(app, "check.summary"), "4 of 4 details match", "Check: summary")
        V2.tap(V2.el(app, "check.matchAndClose"), "Check: Match and close")
    }

    /// P2J-015 · ACC-3.1 · 4.11 Coding on the Payment screen · Check the document › Match and close.
    func test_P2J_015_ACC_3_1() {
        let app = V2.launch(.camille, camera: "garage-nordique-invoice")
        matchGarageNordique(app)
        // Sees: the AI proposes 6120 (written by the coding job after the match)
        V2.screen(app, "coding.screen", "Coding on the Payment screen")
        V2.expectContains(V2.el(app, "coding.account"), "6120", "Coding: account proposed by the AI")
        V2.expectValue(V2.el(app, "coding.account"), "ai", "Coding: the proposal's source")
        V2.shot(app, "ACC-3.1 coding", in: self)
        // Does: taps Split · Visible result: the split sheet opens
        V2.tap(V2.el(app, "coding.split"), "Coding: Split")
        V2.screen(app, "split.screen", "Split sheet")
        V2.shot(app, "ACC-3.1 result", in: self)
    }

    /// P2J-016 · ACC-3.2 · 4.3 Split · Coding › Split. Its way in is ACC-3.1's act, so it replays it
    /// from ACC-3.1's seed (P2J-STEPS.tsv).
    func test_P2J_016_ACC_3_2() {
        let app = V2.launch(.camille, camera: "garage-nordique-invoice")
        matchGarageNordique(app)
        V2.screen(app, "coding.screen", "Coding on the Payment screen")
        V2.tap(V2.el(app, "coding.split"), "Coding: Split")
        V2.screen(app, "split.screen", "Split sheet")
        // Sees: €1,000.00 Aurore and €731.39 Lumen: "€0.01 left to split", Save disabled
        let aurore = V2.el(app, "split.amount.1")
        let lumen = V2.el(app, "split.amount.2")
        V2.expectContains(V2.el(app, "split.entity.1"), "Aurore", "Split: first line's entity")
        V2.expectContains(V2.el(app, "split.entity.2"), "Lumen", "Split: second line's entity")
        V2.expectValue(aurore, "€1,000.00", "Split: Aurore's amount")
        V2.expectValue(lumen, "€731.39", "Split: Lumen's amount")
        V2.expectContains(V2.el(app, "split.left"), "€0.01 left to split", "Split: money left")
        V2.expectDisabled(V2.el(app, "split.save"), "Split: Save while €0.01 is left")
        V2.shot(app, "ACC-3.2 split", in: self)
        // Does: types €731.40; saves · Visible result: the payment shows two lines
        V2.replace(lumen, with: "731.40", "Split: Lumen's amount")
        V2.tap(V2.el(app, "split.save"), "Split: Save")
        V2.screen(app, "coding.screen", "Coding after the split")
        V2.wait(V2.row(app, "coding.line", containingAll: ["Aurore", "€1,000.00"]), "Coding: Aurore line €1,000.00")
        V2.wait(V2.row(app, "coding.line", containingAll: ["Lumen", "€731.40"]), "Coding: Lumen line €731.40")
        XCTAssertEqual(V2.count(app, "coding.line"), 2, "Coding: the payment shows exactly two lines")
        V2.shot(app, "ACC-3.2 result", in: self)
    }
}
