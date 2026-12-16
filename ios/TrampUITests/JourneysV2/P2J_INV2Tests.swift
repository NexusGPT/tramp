import XCTest

/// INV-2 of docs/JOURNEYS.md: money in is tied to invoices. Cabinet Dufour SRL paid €1,210.00 with no reference.
/// iPhone steps INV-2.2 and INV-2.3; INV-2.4 (Invoices) is web.
final class P2J_INV2Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-026 · INV-2.2 · To do (Marc) · opens the app.
    func test_P2J_026_INV_2_2() {
        let app = V2.launch(.marc)
        V2.home(app, "Marc")
        // Sees (the drawing's words): the section "Money in"; "Cabinet Dufour SRL · no reference · not tied to an
        // invoice · €1,210.00 · To confirm"
        V2.wait(V2.row(app, "todo.section", containing: "Money in"), "Home: the Money in section")
        let r = V2.row(app, "todo.row", containingAll: ["Cabinet Dufour SRL", "€1,210.00"])
        V2.wait(r, "Home: money in from Cabinet Dufour SRL")
        V2.expectContainsAll(r, ["no reference", "not tied to an invoice", "To confirm"], "Home: the money-in row's words")
        V2.expectValue(r, "money_in_to_confirm", "Home: the row's kind")
        V2.shot(app, "INV-2.2 Home", in: self)
        // Does: taps it · Visible result: the payment opens
        V2.tap(r, "Home: Cabinet Dufour SRL row")
        V2.screen(app, "moneyin.screen", "Money in and payment screen")
        V2.expectText(V2.el(app, "moneyin.amount"), "€1,210.00", "Money in: amount")
        V2.expectContains(V2.el(app, "moneyin.payer"), "Cabinet Dufour SRL", "Money in: payer")
        V2.shot(app, "INV-2.2 result", in: self)
    }

    /// P2J-027 · INV-2.3 · 4.9 Money in and payment · To do › the row.
    func test_P2J_027_INV_2_3() {
        let app = V2.launch(.marc)
        V2.home(app, "Marc")
        V2.openHomeRow(app, ["Cabinet Dufour SRL", "€1,210.00"], "Cabinet Dufour SRL row")
        V2.screen(app, "moneyin.screen", "Money in and payment screen")
        // Sees: no reference; no suggestion, because no open Dufour invoice equals €1,210.00
        V2.expectValue(V2.el(app, "moneyin.reference"), "none", "Money in: no reference")
        V2.expectGone(V2.el(app, "moneyin.suggestion"), control: V2.el(app, "moneyin.amount"),
                      "Money in: no suggestion is offered")
        V2.shot(app, "INV-2.3 money in", in: self)
        // Does: taps Apply to invoice; picks AUR-2026-0031; amount €1,210.00
        V2.tap(V2.el(app, "moneyin.apply"), "Money in: Apply to invoice")
        V2.tap(V2.row(app, "moneyin.invoice.option", containing: "AUR-2026-0031"), "Apply: invoice AUR-2026-0031")
        V2.replace(V2.el(app, "moneyin.apply.amount"), with: "1210.00", "Apply: amount")
        V2.tap(V2.el(app, "moneyin.apply.confirm"), "Apply: confirm")
        // Visible result: AUR-2026-0031 has €1,210.00 open
        let applied = V2.row(app, "moneyin.application", containing: "AUR-2026-0031")
        V2.expectContains(applied, "€1,210.00", "Money in: applied to AUR-2026-0031")
        V2.expectContainsAll(V2.el(app, "moneyin.invoiceOpen"), ["AUR-2026-0031", "€1,210.00"],
                             "Money in: what AUR-2026-0031 still has open")
        V2.shot(app, "INV-2.3 result", in: self)
    }
}
