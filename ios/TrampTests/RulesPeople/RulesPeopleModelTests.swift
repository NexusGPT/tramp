import XCTest
@testable import Tramp

/// RULES-020…039: every control drives the generated client with the right request, a refusal keeps
/// what was typed, a double tap sends once, and a person without the right sends nothing.
@MainActor
final class RulesPeopleModelTests: XCTestCase {
    override func setUp() { RulesStub.reset() }

    private func ready(_ me: Me = RulesStub.marc) -> RulesPeopleModel {
        RulesPeopleModel(api: RulesStub.client(), me: me, status: .ready, rules: RulesStub.aurore, people: RulesStub.group)
    }

    private func body(_ i: Int) -> [String: Any] { RulesStub.seen[i].body }

    func test_RULES020_loadReadsRulesPeopleAndLinksTogether() async {
        RulesStub.answer("GET /v1/entities/ent_aurore01/rules", 200, RulesStub.example("getRules.aurore"))
        RulesStub.answer("GET /v1/people", 200, RulesStub.example("listPeople.group"))
        RulesStub.answer("GET /v1/connections", 200, RulesStub.example("listConnections.group"))
        let m = RulesPeopleModel(api: RulesStub.client(), me: RulesStub.marc)
        await m.load()
        XCTAssertEqual(m.status, .ready)
        XCTAssertEqual(m.rules?.approvalThreshold.cents, 50_000)
        XCTAssertEqual(m.shownPeople.count, 3)
        XCTAssertEqual(m.link(.bank, of: "ent_aurore01")?.label, "BE12 •••• 2204")
        XCTAssertEqual(Set(RulesStub.seen.map(\.path)), ["/v1/entities/ent_aurore01/rules", "/v1/people", "/v1/connections"])
        XCTAssertEqual(m.entityName, "Centre Aurore")
    }

    func test_RULES021_routeEntityWins() async {
        let m = RulesPeopleModel(api: RulesStub.client(), entityId: "ent_lumen001", me: RulesStub.marc)
        await m.load()
        XCTAssertTrue(RulesStub.seen.contains { $0.path == "/v1/entities/ent_lumen001/rules" })
        XCTAssertEqual(m.entityName, "Centre Lumen")
    }

    func test_RULES022_notBuiltShowsTheContractWords() async {
        let m = RulesPeopleModel(api: RulesStub.client(), me: RulesStub.marc)
        await m.load()
        XCTAssertEqual(m.status, .failed("This part of tramp is not built yet."))
    }

    func test_RULES023_peopleFailingKeepsTheRules() async {
        RulesStub.answer("GET /v1/entities/ent_aurore01/rules", 200, RulesStub.example("getRules.aurore"))
        RulesStub.answer("GET /v1/people", 403, RulesStub.error("not_allowed"))
        let m = RulesPeopleModel(api: RulesStub.client(), me: RulesStub.camille)
        await m.load()
        XCTAssertEqual(m.status, .ready)
        XCTAssertEqual(m.peopleError, "You cannot do this.")
    }

    func test_RULES024_financeLeadSavesTheThreshold() async {
        var saved = RulesStub.aurore
        saved.approvalThreshold = Money(cents: 60_000)
        RulesStub.answer("PUT /v1/entities/ent_aurore01/rules", 200, String(decoding: try! JSONEncoder().encode(saved), as: UTF8.self))
        let m = ready()
        await m.saveThreshold(60_000)
        XCTAssertEqual(RulesStub.seen.count, 1)
        XCTAssertEqual((body(0)["approvalThreshold"] as? [String: Any])?["cents"] as? Int, 60_000)
        XCTAssertNil(body(0)["remindEveryDays"], "absent field = unchanged")
        XCTAssertEqual(m.rules?.approvalThreshold.cents, 60_000)
        XCTAssertEqual(m.notice?.text, "Second approval now from €600.")
    }

    func test_RULES025_aMemberSendsNoRuleChange() async {
        let m = ready(RulesStub.camille)
        XCTAssertFalse(m.canChangeRules)
        await m.saveThreshold(60_000)
        m.chaseEvery = 3
        await m.saveChase()
        XCTAssertTrue(RulesStub.seen.isEmpty)
        XCTAssertEqual(m.rules?.approvalThreshold.cents, 50_000)
    }

    func test_RULES026_refusedThresholdGoesBack() async {
        RulesStub.answer("PUT /v1/entities/ent_aurore01/rules", 403, RulesStub.error("not_allowed"))
        let m = ready()
        await m.saveThreshold(80_000)
        XCTAssertEqual(m.rules?.approvalThreshold.cents, 50_000)
        XCTAssertEqual(m.notice, .init(text: "You cannot do this.", kind: .problem))
    }

    func test_RULES027_chaseSendsBothDays() async {
        RulesStub.answer("PUT /v1/entities/ent_aurore01/rules", 200, RulesStub.example("getRules.aurore"))
        let m = ready()
        m.open(.chase)
        XCTAssertEqual(m.chaseEvery, 5)
        m.chaseEvery = 3
        m.chaseHandOver = 10
        await m.saveChase()
        XCTAssertEqual(body(0)["remindEveryDays"] as? Int, 3)
        XCTAssertEqual(body(0)["handOverAfterDays"] as? Int, 10)
        XCTAssertNil(m.panel)
    }

    func test_RULES028_inviteSendsOneRequestWithRoleAndScope() async {
        RulesStub.answer("POST /v1/people", 201, RulesStub.personAnswer("per_sofia001"), delay: 0.2)
        let m = ready()
        m.open(.invite)
        XCTAssertEqual(m.invite.entityIds, ["ent_aurore01"], "the shown entity is ticked")
        m.invite.name = "Sofia Peeters"
        m.invite.email = "sofia@centres-example.test"
        m.invite.entityIds = ["ent_lumen001"]
        async let first: Void = m.sendInvite()
        async let second: Void = m.sendInvite()
        _ = await (first, second)
        XCTAssertEqual(RulesStub.seen.filter { $0.method == "POST" }.count, 1, "a double tap sends one invite")
        let access = body(0)["access"] as? [String: Any]
        XCTAssertEqual(access?["role"] as? String, "member")
        XCTAssertEqual((access?["scope"] as? [String: Any])?["entityIds"] as? [String], ["ent_lumen001"])
        XCTAssertNil(m.panel)
        XCTAssertEqual(m.notice?.text, "Invite sent to sofia@centres-example.test. The code mail goes out once.")
    }

    func test_RULES029_incompleteInviteSendsNothing() async {
        let m = ready()
        m.open(.invite)
        m.invite.name = "Sofia"
        await m.sendInvite()
        XCTAssertTrue(RulesStub.seen.isEmpty)
        XCTAssertEqual(m.panelError, "Add an email address like name@company.test.")
        XCTAssertEqual(m.panel, .invite)
    }

    func test_RULES030_refusedInviteKeepsWhatWasTyped() async {
        RulesStub.answer("POST /v1/people", 409, RulesStub.error("conflict"))
        let m = ready()
        m.open(.invite)
        m.invite.name = "Sofia Peeters"
        m.invite.email = "sofia@centres-example.test"
        await m.sendInvite()
        XCTAssertEqual(m.panel, .invite)
        XCTAssertEqual(m.invite.email, "sofia@centres-example.test")
        XCTAssertEqual(m.panelError, "Someone changed this in the meantime. Pull to refresh.")
    }

    func test_RULES031_removeSendsDeleteAndDropsThePerson() async {
        RulesStub.answer("DELETE /v1/people/per_camille1", 200, RulesStub.personAnswer("per_camille1"))
        let m = ready()
        let camille = m.shownPeople[0]
        m.open(.remove(camille))
        await m.remove(camille)
        XCTAssertEqual(RulesStub.seen.map(\.method), ["DELETE"])
        XCTAssertFalse(m.people.contains { $0.id == "per_camille1" })
        XCTAssertEqual(m.notice?.text, "Camille Lefèvre no longer has access.")
    }

    func test_RULES032_addEntitySendsTheNameAndReadsMeAgain() async {
        RulesStub.answer("POST /v1/organisation/entities", 201,
                         "{\"entity\":{\"id\":\"ent_nova0001\",\"name\":\"Centre Nova\"},\"groupShown\":true}")
        let m = ready()
        var reread = 0
        m.reloadMe = { reread += 1; return RulesStub.marc }
        m.open(.addEntity)
        await m.addEntity()
        XCTAssertTrue(RulesStub.seen.isEmpty, "an empty name sends nothing")
        m.newEntityName = " Centre Nova "
        await m.addEntity()
        XCTAssertEqual(body(0)["name"] as? String, "Centre Nova")
        XCTAssertEqual(reread, 1)
        XCTAssertEqual(m.notice?.text, "Centre Nova added.")
    }

    func test_RULES033_choosingAnEntityLoadsItsRules() async {
        let m = ready()
        await m.choose("ent_cobalt01")
        XCTAssertEqual(m.entityName, "Centre Cobalt")
        XCTAssertTrue(RulesStub.seen.contains { $0.path == "/v1/entities/ent_cobalt01/rules" })
    }
}
