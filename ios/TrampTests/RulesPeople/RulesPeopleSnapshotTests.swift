import SwiftUI
import XCTest
@testable import Tramp

/// RULES-040…059: every state at 390x844 (the drawn one at 375 too), light and dark, written to
/// DS_CAPTURE_DIR for the eye check against mockups/tramp-12-screens.html#zs12 and org-parts.html#o4.
@MainActor
final class RulesPeopleSnapshotTests: XCTestCase {
    private static let api = TrampClient(baseURL: URL(string: "http://stub.invalid")!, token: { nil }, signedOut: {})

    private func model(_ me: Me = RulesStub.marc, status: RulesPeopleModel.Status = .ready,
                       rules: GetRulesResponse? = RulesStub.aurore, people: [PersonView] = RulesStub.group,
                       edit: (RulesPeopleModel) -> Void = { _ in }) -> RulesPeopleModel {
        let m = RulesPeopleModel(api: Self.api, me: me, status: status, rules: rules, people: people)
        m.links = RulesStub.links
        edit(m)
        return m
    }

    /// A phone: 54 points of status bar, then the screen, 844 high in all.
    private func phone(_ m: RulesPeopleModel, width: CGFloat) -> some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 54)
            RulesPeopleContent(model: m)
        }
        .frame(width: width, height: 844)
        .background(TrampScreenBackground())
    }

    private func shoot(_ name: String, _ m: @autoclosure () -> RulesPeopleModel, widths: [CGFloat] = [390],
                       typeSize: DynamicTypeSize = .large) throws {
        for width in widths {
            var pair: [UIImage] = []
            for dark in [false, true] {
                let file = "rules-\(name)-\(Int(width))-\(dark ? "dark" : "light")"
                let image = try DSRenderer.snapshot(phone(m(), width: width), name: file, width: width, dark: dark,
                                                    typeSize: typeSize)
                XCTAssertEqual(image.size.height, 844, accuracy: 1, file)
                pair.append(image)
            }
            XCTAssertNotEqual(pair[0].pngData(), pair[1].pngData(), "\(name): dark mode changed nothing")
        }
    }

    /// Only Centre Aurore in scope, as in #zs12 (Marc's other centres hidden from the list).
    private static var marcOneCentre: Me {
        var me = RulesStub.marc
        me.entitiesInScope = Array(me.entitiesInScope.prefix(1))
        me.rights["add_entity"] = false
        return me
    }

    private static var alone: (Me, GetRulesResponse, [PersonView]) {
        var rules = RulesStub.aurore
        rules.entityId = "ent_solo00001"
        rules.loneMode = true
        let ines = PersonView(id: "per_solo0001", name: "Inès Martin", initials: "IM", email: "ines@solo-example.test",
                              status: .active, access: .financeLead(AccessFinanceLead(scope: AccessFinanceLeadScope())),
                              jobTitle: "Owner")
        return (RulesStub.alone, rules, [ines])
    }

    private static var longNames: [PersonView] {
        var people = RulesStub.group
        people[0].name = "Camille Lefèvre-Vandenbroucke de Saint-Hubert" // 45 characters
        people[1].jobTitle = "Directrice administrative et financière du groupe"
        return people
    }

    func test_RULES040_drawnRulesOfOneCentre() throws { try shoot("1-drawn", model(Self.marcOneCentre), widths: [390, 375]) }
    func test_RULES041_financeLeadWithCentres() throws { try shoot("2-centres", model()) }
    func test_RULES042_memberSeesReadOnly() throws { try shoot("3-member-read-only", model(RulesStub.camille)) }
    func test_RULES043_approvingAlone() throws {
        let a = Self.alone
        try shoot("4-alone", model(a.0, rules: a.1, people: a.2))
    }
    func test_RULES044_loading() throws { try shoot("5-loading", model(status: .loading, rules: nil, people: [])) }
    func test_RULES045_notBuilt() throws {
        try shoot("6-not-built", model(status: .failed(ErrorWording.text(for: "not_built")), rules: nil, people: []))
    }
    func test_RULES046_invitePanel() throws {
        try shoot("7-invite", model {
            $0.open(.invite)
            $0.invite.name = "Sofia Peeters"
            $0.invite.email = "sofia@centres-example.test"
            $0.invite.entityIds = ["ent_lumen001"]
        })
    }
    func test_RULES047_chasePanel() throws { try shoot("8-chase", model { $0.open(.chase); $0.chaseEvery = 3 }) }
    func test_RULES048_removePanel() throws {
        try shoot("9-remove", model { $0.open(.remove(RulesStub.group[0])) })
    }
    func test_RULES049_addEntityPanel() throws { try shoot("10-add-centre", model { $0.open(.addEntity) }) }
    /// The two lists alone, so the long names sit inside the 844 points (40-character names are tested).
    func test_RULES050_longNames() throws {
        var me = RulesStub.marc
        me.entitiesInScope[1].name = "Centre Lumen Kinésithérapie & Revalidation" // 42 characters
        let m = model(me, people: Self.longNames)
        for dark in [false, true] {
            let lists = VStack(spacing: 16) { RulesEntitiesSection(model: m); RulesPeopleSection(model: m) }
                .padding(.horizontal, TrampMetrics.screenMargin).padding(.top, 54)
                .frame(width: 390, height: 844, alignment: .top).background(TrampScreenBackground())
            let image = try DSRenderer.snapshot(lists, name: "rules-11-long-names-390-\(dark ? "dark" : "light")",
                                                width: 390, dark: dark)
            XCTAssertEqual(image.size.height, 844, accuracy: 1)
        }
    }
    func test_RULES051_afterAnInvite() throws {
        try shoot("12-invited", model { $0.notice = .init(text: "Invite sent to sofia@centres-example.test. The code mail goes out once.", kind: .done) })
    }
    func test_RULES052_needsASecondFinanceLead() throws {
        try shoot("13-needs-second-lead", model(people: RulesStub.group.filter { $0.id != "per_camille1" }))
    }
    func test_RULES053_largestAccessibilityText() throws {
        try shoot("14-ax3", model(Self.marcOneCentre), typeSize: .accessibility3)
    }
    func test_RULES054_inviteRefused() throws {
        try shoot("15-invite-refused", model {
            $0.open(.invite)
            $0.invite.role = .accountant
            $0.invite.name = "Fiduciaire Example"
            $0.invite.email = "team@fiduciaire-example.test"
            $0.panelError = ErrorWording.text(for: "not_allowed")
        })
    }
}
