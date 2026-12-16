import XCTest

/// Group (parent finance): a company tap opens that centre's To do; Renew opens Connections (ios-group).
final class GroupCompanyAndRenewCheck: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testCompanyTapAndRenew() {
        let app = Journey.launch(as: .marc)
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen (Marc)")
        ScreenCheck.open(app, "nav.group")
        Journey.wait(Journey.el(app, "group.screen"), "Group screen")
        let lumen = Journey.row(app, "group.row", containing: "Lumen")
        Journey.wait(Journey.row(app, "group.row", containing: "Aurore"), "Group: Centre Aurore row")
        Journey.wait(Journey.row(app, "group.row", containing: "Cobalt"), "Group: Cobalt row")
        Journey.shot(app, "GR.1 Group", in: self)
        Journey.tap(lumen, "Group: Lumen row")
        Journey.wait(Journey.el(app, "todo.screen"), "Lumen's To do from Group")
        Journey.expectContains(Journey.el(app, "todo.waitingCount"), "3 items", "Lumen's To do: items")
        Journey.expectText(Journey.el(app, "todo.waitingTotal"), "€2,140.00", "Lumen's To do: amount")
        Journey.shot(app, "GR.2 Lumen To do", in: self)

        ScreenCheck.open(app, "nav.group")
        Journey.wait(Journey.el(app, "group.screen"), "Group screen again")
        Journey.tap(Journey.el(app, "group.renew"), "Group: Renew")
        Journey.wait(Journey.el(app, "connections.screen"), "Connections from Renew")
        Journey.shot(app, "GR result Connections", in: self)
    }
}

/// Rules and people, driven in the running app (ios-rules-people): the finance lead sees the rules and
/// the people; a member (Camille) sees the people read-only, never "You cannot do this.".
final class RulesPeopleCheck: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testFinanceLeadSeesRulesAndPeople() {
        let app = Journey.launch(as: .marc)
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen (Marc)")
        ScreenCheck.open(app, "nav.rules")
        Journey.wait(Journey.el(app, "rules.screen"), "Rules and people screen (Marc)")
        // The card's identifier reaches each of its parts; the approval rows carry their words as one label.
        Journey.wait(Journey.row(app, "rules.threshold", containing: "Under €500"), "Rules: the row \"Under €500\"")
        Journey.wait(Journey.row(app, "rules.threshold", containing: "€500 and more, Camille, then Marc"),
                     "Rules: the row \"€500 and more\", Camille then Marc")
        Journey.wait(Journey.row(app, "rules.people", containing: "Camille"), "Rules: Camille in People")
        XCTAssertFalse(Journey.el(app, "rules.error").exists, "Rules (Marc): no error")
        Journey.shot(app, "RP.1 Rules and people (Marc)", in: self)

        // A change saved through the service: remind every 5 days → 6 (screens.sh reads it back in the database).
        Journey.tap(Journey.el(app, "rules.chase.edit"), "Rules: Edit chasing")
        let remind = Journey.el(app, "rules.chase.remind")
        Journey.wait(remind, "Chase panel: Remind every")
        XCTAssertEqual(remind.value as? String, "5 days", "Chase panel: remind every 5 days")
        remind.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5)).tap() // its "+" button
        XCTAssertEqual(remind.value as? String, "6 days", "Chase panel: remind every 6 days after +")
        Journey.shot(app, "RP.1b Chase panel, 6 days", in: self)
        Journey.tap(Journey.el(app, "rules.chase.save"), "Chase panel: Save")
        Journey.expectGone(Journey.el(app, "rules.chase.save"), control: Journey.el(app, "rules.chase"), "Chase panel closes after Save")
        let sentence = Journey.el(app, "rules.chase").staticTexts
            .matching(NSPredicate(format: "label CONTAINS %@", "remind every 6 days")).firstMatch
        Journey.wait(sentence, "Chase card after Save: \"remind every 6 days\"")
        Journey.shot(app, "RP.1c Chase card after Save", in: self)
    }

    func testMemberSeesPeopleReadOnly() {
        let app = Journey.launch(as: .camille)
        Journey.wait(Journey.el(app, "todo.screen"), "To do screen (Camille)")
        ScreenCheck.open(app, "nav.rules")
        Journey.wait(Journey.el(app, "rules.screen"), "Rules and people screen (Camille)")
        Journey.wait(Journey.row(app, "rules.people", containing: "Marc"), "Rules (Camille): Marc in People")
        XCTAssertFalse(Journey.el(app, "rules.error").exists, "Rules (Camille): no \"You cannot do this.\"")
        XCTAssertFalse(app.staticTexts["You cannot do this."].exists, "Rules (Camille): no refusal words")
        Journey.shot(app, "RP.2 Rules and people (Camille)", in: self)
    }
}
