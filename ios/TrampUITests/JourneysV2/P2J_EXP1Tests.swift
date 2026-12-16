import XCTest

/// EXP-1 of docs/JOURNEYS.md: Lucas completes a meal expense (Brasserie du Parc, €86.40, card, 12 Nov).
/// iPhone steps EXP-1.1 to EXP-1.4; EXP-1.5 (Inès approves) is a web step of tests-journeys-web.
/// Each method starts from the seed checkpoint named in P2J-STEPS.tsv (the state as that step starts).
final class P2J_EXP1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The expense screen as reached from Home (EXP-1.1's act, which writes nothing).
    private func openExpense(_ app: XCUIApplication) {
        V2.home(app, "Lucas")
        V2.openHomeRow(app, ["Brasserie du Parc", "€86.40"], "Brasserie du Parc expense row")
        V2.screen(app, "expense.screen", "Expense screen")
    }

    /// P2J-001 · EXP-1.1 · I1 To do, expenses card · opens the app.
    func test_P2J_001_EXP_1_1() {
        let app = V2.launch(.lucas)
        V2.home(app, "Lucas")
        // Sees: "Brasserie du Parc €86.40: receipt, memo, attendees missing"
        let r = V2.row(app, "todo.row", containingAll: ["Brasserie du Parc", "€86.40"])
        V2.expectContainsAll(r, ["receipt", "memo", "attendees", "missing"], "Home: what the expense still needs")
        V2.shot(app, "EXP-1.1 Home", in: self)
        // Does: taps the row · Visible result: the expense opens
        V2.tap(r, "Home: Brasserie du Parc expense row")
        V2.screen(app, "expense.screen", "Expense screen")
        V2.expectText(V2.el(app, "expense.supplier"), "Brasserie du Parc", "Expense: supplier")
        V2.expectText(V2.el(app, "expense.amount"), "€86.40", "Expense: amount")
        V2.shot(app, "EXP-1.1 result", in: self)
    }

    /// P2J-002 · EXP-1.2 · I2 Expense · Home › the expense row.
    func test_P2J_002_EXP_1_2() {
        let app = V2.launch(.lucas, photoLibrary: "brasserie-du-parc-12nov")
        openExpense(app)
        // Sees: the camera; above the shutter, one camera-roll photo of 12 Nov proposed
        V2.wait(V2.el(app, "expense.camera"), "Expense: camera")
        V2.expectContains(V2.el(app, "expense.suggestion"), "12 Nov", "Expense: camera-roll photo of 12 Nov proposed")
        V2.shot(app, "EXP-1.2 camera", in: self)
        // Does: taps Attach · Visible result: "Checked" on the receipt
        V2.tap(V2.el(app, "expense.attach"), "Expense: Attach")
        V2.expectContains(V2.el(app, "expense.requirement.receipt"), "Checked", "Expense: receipt checked")
        V2.expectValue(V2.el(app, "expense.requirement.receipt"), "met", "Expense: receipt requirement")
        V2.shot(app, "EXP-1.2 result", in: self)
    }

    /// P2J-003 · EXP-1.3 · I2 Expense · the memo field.
    func test_P2J_003_EXP_1_3() {
        let app = V2.launch(.lucas)
        openExpense(app)
        V2.tap(V2.el(app, "expense.memo"), "Expense: memo field")
        // Sees: the memo suggestion "Client lunch"; the attendee book
        let suggestion = V2.el(app, "expense.memo.suggestion")
        V2.expectContains(suggestion, "Client lunch", "Expense: memo suggestion")
        V2.shot(app, "EXP-1.3 memo", in: self)
        // Does: picks "Client lunch"; adds attendee Jean Dupont (client)
        V2.tap(suggestion, "Expense: pick Client lunch")
        V2.tap(V2.el(app, "expense.attendees.add"), "Expense: add an attendee")
        let dupont = V2.row(app, "expense.attendees.option", containing: "Jean Dupont")
        V2.tap(dupont, "Attendee book: Jean Dupont")
        // Visible result: the three requirements met
        V2.expectContains(V2.el(app, "expense.memo"), "Client lunch", "Expense: memo kept")
        V2.expectContains(V2.el(app, "expense.attendee"), "Jean Dupont", "Expense: attendee added")
        V2.expectValue(V2.el(app, "expense.requirement.receipt"), "met", "Expense: receipt requirement")
        V2.expectValue(V2.el(app, "expense.requirement.memo"), "met", "Expense: memo requirement")
        V2.expectValue(V2.el(app, "expense.requirement.attendees"), "met", "Expense: attendees requirement")
        V2.shot(app, "EXP-1.3 result", in: self)
    }

    /// P2J-004 · EXP-1.4 · I2 Expense · Submit.
    func test_P2J_004_EXP_1_4() {
        let app = V2.launch(.lucas)
        openExpense(app)
        // Sees: the completed expense
        V2.expectValue(V2.el(app, "expense.requirement.attendees"), "met", "Expense: complete before Submit")
        V2.shot(app, "EXP-1.4 complete", in: self)
        // Does: taps Submit · Visible result: "Sent to Inès"
        V2.tap(V2.el(app, "expense.submit"), "Expense: Submit")
        V2.expectContains(V2.el(app, "expense.state"), "Sent to Inès", "Expense: sent to the reviewer")
        V2.shot(app, "EXP-1.4 result", in: self)
    }
}
