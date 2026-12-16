import XCTest

/// CLOSE-1 of docs/JOURNEYS.md: Marc closes October for Centre Aurore; Camille clears the last open item
/// and her two close tasks on the iPhone. iPhone steps CLOSE-1.3, 1.4 and 1.5; the others are web.
final class P2J_CLOSE1Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// P2J-017 · CLOSE-1.3 · To do · opens the app.
    func test_P2J_017_CLOSE_1_3() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        // Sees: Garage Nordique, paid 17 Oct
        let gn = V2.row(app, "todo.row", containingAll: ["Garage Nordique", "17 Oct"])
        V2.wait(gn, "Home: Garage Nordique, paid 17 Oct")
        V2.shot(app, "CLOSE-1.3 Home", in: self)
        // Does: taps the item · Visible result: the Payment camera opens, as in v1 J1
        V2.tap(gn, "Home: Garage Nordique")
        V2.screen(app, "payment.screen", "Payment camera")
        V2.expectText(V2.el(app, "payment.card.supplier"), "Garage Nordique", "Payment card: supplier")
        V2.wait(V2.el(app, "payment.shutter"), "Payment: shutter")
        V2.shot(app, "CLOSE-1.3 result", in: self)
    }

    /// P2J-018 · CLOSE-1.4 · Check the document · To do › the item, then the shutter.
    /// The visible result has a phone part (the item closes) and a web part (Marc's Close of a month reads
    /// 58 of 58): this test asserts the phone part; the web journey case covers the web part (JOURNEYS-V2-PHONE.md, ruling 3).
    func test_P2J_018_CLOSE_1_4() {
        let app = V2.launch(.camille, camera: "garage-nordique-invoice")
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Garage Nordique"], "Garage Nordique")
        V2.screen(app, "payment.screen", "Payment camera")
        V2.tap(V2.el(app, "payment.shutter"), "Payment: shutter")
        V2.screen(app, "check.screen", "Check the document")
        // Sees: the four read details checked against the payment
        V2.expectContains(V2.el(app, "check.summary"), "4 of 4 details match", "Check: summary")
        V2.expectText(V2.el(app, "check.detail.supplier"), "Garage Nordique", "Check: supplier read")
        V2.expectText(V2.el(app, "check.detail.total"), "€1,731.40", "Check: total read")
        V2.wait(V2.el(app, "check.detail.date"), "Check: date read")
        V2.wait(V2.el(app, "check.detail.reference"), "Check: reference read")
        V2.shot(app, "CLOSE-1.4 check", in: self)
        // Does: taps Match and close · Visible result (phone part): the item is closed
        V2.tap(V2.el(app, "check.matchAndClose"), "Check: Match and close")
        V2.tap(V2.el(app, "nav.todo"), "Navigation: Home")
        V2.home(app, "Camille, after the match")
        V2.expectGone(V2.row(app, "todo.row", containing: "Garage Nordique"),
                      control: V2.row(app, "todo.row", containing: "Cabinet Alpha"),
                      "Home: Garage Nordique closed")
        V2.shot(app, "CLOSE-1.4 result", in: self)
    }

    /// P2J-019 · CLOSE-1.5 · I1 Close tasks · To do › the close_task row.
    func test_P2J_019_CLOSE_1_5() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        V2.tap(V2.rowOfKind(app, "close_task"), "Home: the close_task row")
        V2.screen(app, "closetasks.screen", "Close tasks screen")
        // Sees: her two close tasks of October
        let first = app.descendants(matching: .any).matching(identifier: "closetasks.row").element(boundBy: 0)
        let second = app.descendants(matching: .any).matching(identifier: "closetasks.row").element(boundBy: 1)
        V2.wait(second, "Close tasks: a second task")
        XCTAssertEqual(V2.count(app, "closetasks.row"), 2, "Close tasks: exactly her two tasks of October")
        V2.expectContains(first, "October", "Close tasks: first task is October's")
        V2.expectContains(second, "October", "Close tasks: second task is October's")
        V2.shot(app, "CLOSE-1.5 tasks", in: self)
        // Does: marks both done, with the evidence each task asks for (a note)
        for (i, task) in [first, second].enumerated() {
            V2.tap(task, "Close tasks: task \(i + 1)")
            V2.type(V2.el(app, "closetasks.evidence.note"), "Done and checked on 17 Nov", "Close task \(i + 1): evidence note")
            V2.tap(V2.el(app, "closetasks.markDone"), "Close task \(i + 1): Mark done")
        }
        // Visible result: the two tasks marked done
        V2.expectValue(first, "done", "Close tasks: first task")
        V2.expectValue(second, "done", "Close tasks: second task")
        V2.shot(app, "CLOSE-1.5 result", in: self)
    }
}
