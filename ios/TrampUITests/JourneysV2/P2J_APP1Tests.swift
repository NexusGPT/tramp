import XCTest

/// APP-1 of docs/JOURNEYS.md: Inès Lambert pays Carrefour Market €18.40 with Aurore's card on 13 Nov,
/// then sends the receipt from the phone. iPhone steps APP-1.1, 1.2 and 1.3.
final class P2J_APP1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The Carrefour Market expense, opened from the push "Carrefour Market · Receipt needed".
    private func openFromPush(_ app: XCUIApplication) {
        V2.screen(app, "expense.screen", "Expense (from the push)")
        V2.expectContains(V2.el(app, "expense.supplier"), "Carrefour Market", "Expense: supplier")
    }

    /// P2J-037 · APP-1.1 · a push on the lock screen · notice › the prompt after a payment.
    /// The push itself shows outside the app; the test opens it through the newest-notice launch setting.
    func test_P2J_037_APP_1_1() {
        let app = V2.launch(.ines, arrival: .newestNotice)
        // Visible result: the expense opens with the camera
        openFromPush(app)
        V2.wait(V2.el(app, "expense.camera"), "Expense: camera open")
        V2.wait(V2.el(app, "expense.shutter"), "Expense: shutter")
        V2.shot(app, "APP-1.1 result", in: self)
    }

    /// P2J-038 · APP-1.2 · I2 Expense, camera open · notice › tapped at APP-1.1.
    func test_P2J_038_APP_1_2() {
        let app = V2.launch(.ines, arrival: .newestNotice, camera: "carrefour-market-receipt")
        openFromPush(app)
        // Sees: the payment of 13 Nov, €18.40, "Needs: receipt, memo"
        V2.expectText(V2.el(app, "expense.amount"), "€18.40", "Expense: amount")
        V2.expectContains(V2.el(app, "expense.date"), "13 Nov", "Expense: date")
        V2.expectContainsAll(V2.el(app, "expense.needs"), ["Needs", "receipt", "memo"], "Expense: what it needs")
        V2.shot(app, "APP-1.2 camera", in: self)
        // Does: takes the photo · Visible result: the photo is read
        V2.tap(V2.el(app, "expense.shutter"), "Expense: shutter")
        V2.wait(V2.el(app, "expense.check"), "Expense: the read result of the photo")
        V2.expectValue(V2.el(app, "expense.requirement.receipt"), "met", "Expense: receipt requirement")
        V2.shot(app, "APP-1.2 result", in: self)
    }

    /// P2J-039 · APP-1.3 · I2 Expense · the shutter (APP-1.2). Its way in is APP-1.2's photo, so it replays
    /// it from APP-1.2's seed (P2J-STEPS.tsv). "Camille's Home gains one expense row": Camille's Home is read
    /// before and after, so the row is new, not already there.
    func test_P2J_039_APP_1_3() {
        // Before: Camille's Home holds no Carrefour Market expense (positive control: Garage Nordique).
        var app = V2.launch(.camille)
        V2.home(app, "Camille, before")
        V2.expectGone(V2.row(app, "todo.row", containing: "Carrefour Market"),
                      control: V2.row(app, "todo.row", containing: "Garage Nordique"),
                      "Camille's Home before: no Carrefour Market expense")
        app.terminate()

        app = V2.launch(.ines, arrival: .newestNotice, camera: "carrefour-market-receipt")
        openFromPush(app)
        V2.tap(V2.el(app, "expense.shutter"), "Expense: shutter")
        // Sees: "Checked: amount, supplier, date"
        V2.expectContainsAll(V2.el(app, "expense.check"), ["Checked", "amount", "supplier", "date"], "Expense: check result")
        V2.shot(app, "APP-1.3 checked", in: self)
        // Does: types the memo "Water for the team meeting"; submits
        V2.type(V2.el(app, "expense.memo"), "Water for the team meeting", "Expense: memo")
        V2.tap(V2.el(app, "expense.submit"), "Expense: Submit")
        V2.expectValue(V2.el(app, "expense.state"), "submitted", "Expense: submitted")
        app.terminate()

        // Visible result: Camille's Home gains one expense row
        app = V2.launch(.camille)
        V2.home(app, "Camille, after")
        let row = V2.row(app, "todo.row", containingAll: ["Carrefour Market", "€18.40"])
        V2.wait(row, "Camille's Home after: the Carrefour Market expense row")
        V2.expectEqualCount(app, "todo.row", containingAll: ["Carrefour Market", "€18.40"], 1,
                            "Camille's Home after: exactly one new expense row")
        V2.shot(app, "APP-1.3 result", in: self)
    }
}
