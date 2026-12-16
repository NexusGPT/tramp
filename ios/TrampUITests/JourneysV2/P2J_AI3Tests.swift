import XCTest

/// AI-3 of docs/JOURNEYS.md: the invoice helper drafts Delvaux's bill "Factuur 2026-1188" from the mailbox.
/// iPhone steps AI-3.2, 3.3 and 3.4; AI-3.1 is the mail read (no screen).
final class P2J_AI3Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// Home › the Delvaux draft bill row (lead's ruling, Q26): the bill of Factuur 2026-1188.
    private func openDraft(_ app: XCUIApplication) {
        V2.home(app, "Camille")
        V2.openHomeRow(app, ["Delvaux", "2026-1188"], "the Delvaux draft bill row")
        V2.screen(app, "bill.screen", "Bill screen with the AI box")
    }

    /// P2J-031 · AI-3.2 · 4.2 AI box on version 1's Bill · To do › the Delvaux bill row.
    func test_P2J_031_AI_3_2() {
        let app = V2.launch(.camille)
        openDraft(app)
        // Sees: the read values with AI marks; two lines adding up to €1,633.46; the flag "new bank account"
        V2.wait(V2.el(app, "ai.box"), "Bill: the AI box")
        V2.expectValue(V2.el(app, "bill.amount"), "ai", "Bill: the total carries the AI mark")
        V2.expectText(V2.el(app, "bill.amount"), "€1,633.46", "Bill: total read")
        V2.wait(app.descendants(matching: .any).matching(identifier: "bill.line").element(boundBy: 1), "Bill: a second line")
        XCTAssertEqual(V2.count(app, "bill.line"), 2, "Bill: exactly two lines")
        let flag = V2.el(app, "ai.flag.newBankAccount")
        V2.wait(flag, "AI box: the new bank account flag")
        XCTAssertTrue(Journey.text(flag).localizedCaseInsensitiveContains("new bank account"), "AI box: flag words")
        V2.shot(app, "AI-3.2 AI box", in: self)
        // Does: calls the supplier (outside tramp) · Visible result: the flag and its source
        let source = V2.wait(V2.el(app, "ai.flag.source"), "AI box: the flag's source")
        XCTAssertFalse(Journey.text(source).isEmpty, "AI box: the source has words")
        V2.shot(app, "AI-3.2 result", in: self)
    }

    /// P2J-032 · AI-3.3 · 4.2 AI box · the flag's dismiss.
    func test_P2J_032_AI_3_3() {
        let app = V2.launch(.camille)
        openDraft(app)
        V2.tap(V2.el(app, "ai.flag.dismiss"), "AI box: dismiss the flag")
        // Sees: the flag · Does: dismisses it with "confirmed by phone with Delvaux"; submits; approves step 1
        V2.type(V2.el(app, "ai.flag.reason"), "confirmed by phone with Delvaux", "Dismiss: reason")
        V2.tap(V2.el(app, "ai.flag.reason.save"), "Dismiss: save")
        V2.expectValue(V2.el(app, "ai.flag.newBankAccount"), "dismissed", "AI box: the flag")
        V2.expectContains(V2.el(app, "ai.flag.newBankAccount"), "confirmed by phone with Delvaux", "AI box: the reason shown")
        V2.tap(V2.el(app, "bill.submit"), "Bill: Submit")
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Camille)")
        // Visible result: step 1 done; the AI did not create the bill alone (Delvaux has 1 earlier bill)
        V2.expectValue(V2.el(app, "bill.step.1"), "done", "Bill: step 1")
        V2.expectContains(V2.el(app, "ai.box.why"), "1 earlier bill", "AI box: why a person had to check it")
        V2.shot(app, "AI-3.3 result", in: self)
    }

    /// P2J-033 · AI-3.4 · I2 Approve · notice › to the next approver after AI-3.3.
    func test_P2J_033_AI_3_4() {
        let app = V2.launch(.marc, arrival: .newestNotice)
        V2.screen(app, "approve.screen", "Approve screen (from the notice)")
        // Sees: the bill at step 2
        V2.expectContains(V2.el(app, "approve.subject"), "Delvaux", "Approve: the bill")
        V2.expectValue(V2.el(app, "approve.step.1"), "done", "Approve: step 1 already done")
        V2.expectContains(V2.el(app, "approve.step.2"), "Marc", "Approve: step 2 is Marc's")
        V2.shot(app, "AI-3.4 Approve", in: self)
        // Does: approves step 2 · Visible result: payment follows v1 J3, with no AI part
        V2.tap(V2.el(app, "approve.approve"), "Approve: Approve (Marc)")
        V2.expectValue(V2.el(app, "approve.step.2"), "done", "Approve: step 2")
        V2.tap(V2.el(app, "approve.pay"), "Approve: go to Pay")
        V2.screen(app, "pay.screen", "Confirm payment, as in v1 J3")
        V2.expectText(V2.el(app, "pay.amount"), "€1,633.46", "Pay: amount")
        V2.expectGone(V2.el(app, "ai.box"), control: V2.el(app, "pay.payWithBank"), "Pay: no AI part")
        V2.shot(app, "AI-3.4 result", in: self)
    }
}
