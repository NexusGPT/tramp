import XCTest

/// BUD-2 of docs/JOURNEYS.md: the Delvaux bill (€1,633.46) meets the budget line Aurore / 6130 Transport.
/// iPhone steps BUD-2.1 to BUD-2.5; BUD-2.6 (Marc's Budget page) is web.
/// The budget block's words follow the picked drawing ("Plan for November · Used so far · This bill · Left after",
/// header "Over by €113.46"), where it words them differently from the journey (the picked
/// drawing's wording wins). Each value sits in its own element.
final class P2J_BUD2Tests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The budget block on the bill, as on 17 Nov before Marc's step: plan €2,000.00, used €480.00.
    private func expectBudgetBlock(_ app: XCUIApplication, used: String, _ who: String) {
        V2.expectContains(V2.el(app, "bill.budget.line"), "Aurore / 6130 Transport", "Budget block (\(who)): line")
        V2.expectContains(V2.el(app, "bill.budget.line"), "Over by €113.46", "Budget block (\(who)): over by")
        V2.expectContainsAll(V2.el(app, "bill.budget.plan"), ["Plan for November", "€2,000.00"], "Budget block (\(who)): plan")
        V2.expectContainsAll(V2.el(app, "bill.budget.used"), ["Used so far", used], "Budget block (\(who)): used so far")
        V2.expectContainsAll(V2.el(app, "bill.budget.thisBill"), ["This bill", "€1,633.46"], "Budget block (\(who)): this bill")
        V2.expectContains(V2.el(app, "bill.budget.left"), "Left after", "Budget block (\(who)): left after")
        V2.expectContainsAny(V2.el(app, "bill.budget.left"), ["−€113.46", "-€113.46"], "Budget block (\(who)): left after, the amount")
    }

    /// P2J-009 · BUD-2.1 · W4 Budget field on version 1's Bill · Bills › Delvaux, as in v1 J3 step 2.
    func test_P2J_009_BUD_2_1() {
        let app = V2.launch(.camille)
        V2.home(app, "Camille")
        Journey.openDelvauxBill(app)
        // Sees: the bill €1,633.46; the budget block
        expectBudgetBlock(app, used: "€480.00", "Camille")
        V2.shot(app, "BUD-2.1 bill with budget", in: self)
        // Does: approves step 1 · Visible result: step 1 done
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Camille)")
        V2.expectContains(V2.el(app, "bill.step.1"), "Camille", "Bill: step 1 is Camille's")
        V2.expectValue(V2.el(app, "bill.step.1"), "done", "Bill: step 1")
        V2.expectContains(V2.el(app, "bill.step.2"), "Nora", "Bill: step 2 is the budget owner's")
        V2.shot(app, "BUD-2.1 result", in: self)
    }

    /// P2J-010 · BUD-2.2 · To do (Nora) · opens the app.
    func test_P2J_010_BUD_2_2() {
        let app = V2.launch(.nora)
        V2.home(app, "Nora")
        // Sees: "Delvaux Transport & Logistique BVBA · budget owner step"
        let r = V2.row(app, "todo.row", containingAll: ["Delvaux Transport & Logistique BVBA", "budget owner step"])
        V2.wait(r, "Home: Delvaux row, budget owner step")
        V2.shot(app, "BUD-2.2 Home", in: self)
        // Does: taps the row · Visible result: the bill opens
        V2.tap(r, "Home: Delvaux row")
        V2.screen(app, "bill.screen", "Bill screen")
        V2.expectText(V2.el(app, "bill.supplier"), "Delvaux Transport & Logistique BVBA", "Bill: supplier")
        V2.expectText(V2.el(app, "bill.amount"), "€1,633.46", "Bill: amount")
        V2.shot(app, "BUD-2.2 result", in: self)
    }

    /// P2J-011 · BUD-2.3 · W4 Budget field · To do › the row.
    func test_P2J_011_BUD_2_3() {
        let app = V2.launch(.nora)
        V2.home(app, "Nora")
        V2.openHomeRow(app, ["Delvaux Transport & Logistique BVBA", "budget owner step"], "Delvaux row")
        V2.screen(app, "bill.screen", "Bill screen")
        // Sees: the same budget block
        expectBudgetBlock(app, used: "€480.00", "Nora")
        V2.shot(app, "BUD-2.3 bill with budget", in: self)
        // Does: approves · Visible result: her step done
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Nora)")
        V2.expectContains(V2.el(app, "bill.step.2"), "Nora", "Bill: step 2 is Nora's")
        V2.expectValue(V2.el(app, "bill.step.2"), "done", "Bill: Nora's step")
        V2.shot(app, "BUD-2.3 result", in: self)
    }

    /// P2J-012 · BUD-2.4 · W4 Budget field · notice › to the next approver after BUD-2.3.
    func test_P2J_012_BUD_2_4() {
        let app = V2.launch(.marc, arrival: .newestNotice)
        V2.screen(app, "bill.screen", "Bill screen (Marc, from the notice)")
        V2.expectText(V2.el(app, "bill.supplier"), "Delvaux Transport & Logistique BVBA", "Bill: supplier")
        // Sees: the same block
        expectBudgetBlock(app, used: "€480.00", "Marc")
        V2.shot(app, "BUD-2.4 bill with budget", in: self)
        // Does: approves the step for €500 and more · Visible result: the actual becomes €2,113.46
        // (the drawing's word: "Used so far")
        V2.tap(V2.el(app, "bill.approve"), "Bill: Approve (Marc)")
        V2.expectContainsAll(V2.el(app, "bill.budget.used"), ["Used so far", "€2,113.46"], "Budget block after Marc: used so far")
        V2.expectValue(V2.el(app, "bill.step.3"), "done", "Bill: Marc's step")
        V2.shot(app, "BUD-2.4 result", in: self)
    }

    /// P2J-013 · BUD-2.5 · W3 My budget lines · notice › the 80% alert after BUD-2.4.
    func test_P2J_013_BUD_2_5() {
        let app = V2.launch(.nora, arrival: .newestNotice)
        V2.screen(app, "budgetlines.screen", "My budget lines screen (from the alert)")
        // Sees (the drawing's words): "Over the plan", "Aurore / 6130 Transport is at 106% of November."
        V2.expectContainsAll(V2.el(app, "budgetlines.alert"),
                             ["Over the plan", "Aurore / 6130 Transport is at 106% of November"], "My budget lines: the alert")
        // Visible result: the line at 106%
        let line = V2.row(app, "budgetlines.row", containing: "Aurore / 6130 Transport")
        V2.expectContains(line, "106%", "My budget lines: Aurore / 6130 Transport at 106%")
        V2.shot(app, "BUD-2.5 result", in: self)
    }
}
