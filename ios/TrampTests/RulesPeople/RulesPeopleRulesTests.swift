import XCTest
@testable import Tramp

/// RULES-001…019: who is in an entity, who approves, the chase days, and every word built from data
/// (contracts/examples: listPeople.group, getRules.aurore, listConnections.group).
final class RulesPeopleRulesTests: XCTestCase {
    private let aurore = "ent_aurore01"
    private var group: [PersonView] { RulesStub.group }

    func test_RULES001_auroreShowsItsMemberTheFinanceLeadAndTheAccountant() {
        let names = RulesPeopleRules.people(of: aurore, in: group).map(\.name)
        XCTAssertEqual(names, ["Camille Lefèvre", "Marc Dumont-Vanderstraeten", "Accountant"])
    }

    func test_RULES002_removedPeopleAreNotShown() {
        var people = group
        people[0].status = .removed
        XCTAssertFalse(RulesPeopleRules.people(of: aurore, in: people).contains { $0.id == "per_camille1" })
    }

    func test_RULES003_camilleThenMarc() {
        let first = RulesPeopleRules.firstStep(of: aurore, in: group)
        let second = RulesPeopleRules.secondStep(of: aurore, in: group)
        XCTAssertEqual(first.map(\.id), ["per_camille1"])
        XCTAssertEqual(second.map(\.id), ["per_marc0001"])
        XCTAssertTrue(RulesPeopleRules.hasSecondApprover(first, second))
        XCTAssertEqual(RulesPeopleCopy.steps(first, second), "Camille, then Marc")
    }

    func test_RULES004_theOnlyFinanceLeadCannotGiveBothSteps() {
        let marcOnly = group.filter { $0.id == "per_marc0001" }
        let first = RulesPeopleRules.firstStep(of: aurore, in: marcOnly)
        XCTAssertEqual(first.map(\.id), ["per_marc0001"])
        XCTAssertFalse(RulesPeopleRules.hasSecondApprover(first, RulesPeopleRules.secondStep(of: aurore, in: marcOnly)))
    }

    func test_RULES005_chaseDaysFollowTheServiceRhythm() {
        XCTAssertEqual(RulesPeopleRules.reminderDays(every: 5, handOver: 14), [5, 10])
        XCTAssertEqual(RulesPeopleRules.dots(every: 5, handOver: 14), [.ask, .remind(5), .remind(10), .handOver(14)])
        XCTAssertEqual(RulesPeopleCopy.chaseSentence(every: 5, handOver: 14),
                       "Ask the next day, remind every 5 days, hand it to parent finance on day 14.")
        XCTAssertEqual(RulesPeopleRules.reminderDays(every: 14, handOver: 14), [])
        XCTAssertEqual(RulesPeopleCopy.chaseSentence(every: 20, handOver: 14),
                       "Ask the next day, no reminder, hand it to parent finance on day 14.")
    }

    func test_RULES006_manyRemindersFoldIntoAPlusDot() {
        XCTAssertEqual(RulesPeopleRules.dots(every: 1, handOver: 120),
                       [.ask, .remind(2), .remind(3), .remind(4), .more(115), .handOver(120)])
    }

    func test_RULES007_thresholdScaleAndSteps() {
        XCTAssertEqual(RulesPeopleRules.scaleTop(50_000), 200_000)
        XCTAssertEqual(RulesPeopleRules.scaleTop(250_000), 300_000)
        XCTAssertEqual(RulesPeopleRules.snapped(52_400, top: 200_000), 50_000)
        XCTAssertEqual(RulesPeopleRules.snapped(-10, top: 200_000), 0)
        XCTAssertEqual(RulesPeopleRules.snapped(999_999, top: 200_000), 200_000)
    }

    func test_RULES008_wholeEurosAsDrawn() {
        XCTAssertEqual(RulesPeopleCopy.euros(50_000), "€500")
        XCTAssertEqual(RulesPeopleCopy.euros(100_000), "€1,000")
        XCTAssertEqual(RulesPeopleCopy.euros(50_050), "€500.50")
        XCTAssertEqual(RulesPeopleCopy.under(50_000), "Under €500")
        XCTAssertEqual(RulesPeopleCopy.andMore(50_000), "€500 and more")
    }

    func test_RULES009_personLines() {
        let lines = RulesPeopleRules.people(of: aurore, in: group)
            .map { RulesPeopleCopy.personDetail($0, entityId: aurore, wordPlural: "Centres") }
        XCTAssertEqual(lines, ["Centre manager · notified", "Parent finance · all centres", "Reads only · month export"])
        var invited = group[0]
        invited.status = .invited
        XCTAssertEqual(RulesPeopleCopy.personDetail(invited, entityId: aurore, wordPlural: "Centres"), "Centre manager · invited")
    }

    func test_RULES010_entityLinesFromTheLinks() {
        let links = RulesStub.links
        func line(_ id: String) -> String {
            let c = links.first { $0.entity.id == id }!.connections
            return RulesPeopleCopy.entityDetail(bank: c.first { $0.kind == .bank }, mailbox: c.first { $0.kind == .mailbox },
                                                people: RulesPeopleRules.workers(of: id, in: group))
        }
        XCTAssertEqual(line("ent_aurore01"), "BNP 2204 · aurore@ · 2 people")
        XCTAssertEqual(line("ent_lumen001"), "Belfius 5530 · lumen@ · 2 people")
        XCTAssertEqual(RulesPeopleCopy.entityDetail(bank: nil, mailbox: nil, people: 1), "1 person")
        XCTAssertEqual(RulesPeopleCopy.entityInitials("Centre Aurore", word: "Centre"), "AU")
        XCTAssertEqual(RulesPeopleCopy.entityInitials("Atelier Martin", word: "Company"), "AT")
    }

    func test_RULES011_inviteDraftSaysWhatIsMissingInPanelOrder() {
        var d = RulesInviteDraft()
        XCTAssertEqual(d.problem, "Add the person's name.")
        d.name = "  Sofia Peeters "
        d.email = "sofia@centres"
        XCTAssertEqual(d.problem, "Add an email address like name@company.test.")
        d.email = "sofia@centres-example.test"
        XCTAssertEqual(d.problem, "Pick where this person works.")
        d.entityIds = ["ent_lumen001"]
        XCTAssertNil(d.problem)
        d.role = .accountant
        d.entityIds = []
        XCTAssertNil(d.problem, "an accountant reaches every entity: no scope to pick")
    }

    func test_RULES012_inviteBodyCarriesRoleAndScope() throws {
        var d = RulesInviteDraft(name: "Sofia Peeters", email: "sofia@centres-example.test", jobTitle: "", role: .member,
                                 allEntities: false, entityIds: ["ent_lumen001"])
        var json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(d.body)) as! [String: Any]
        let access = json["access"] as! [String: Any]
        XCTAssertEqual(access["role"] as? String, "member")
        XCTAssertEqual((access["scope"] as? [String: Any])?["entityIds"] as? [String], ["ent_lumen001"])
        XCTAssertTrue(json["jobTitle"] is NSNull)
        XCTAssertEqual(json["name"] as? String, "Sofia Peeters")
        d.role = .financeLead
        json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(d.body)) as! [String: Any]
        XCTAssertEqual((json["access"] as! [String: Any])["role"] as? String, "finance_lead")
        XCTAssertEqual(((json["access"] as! [String: Any])["scope"] as? [String: Any])?["kind"] as? String, "organisation")
    }
}
