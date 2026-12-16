import Foundation
import Observation

/// Rules and people's one state object: the shown entity's rules, the people, the entities with
/// their links, the open panel and the write in flight. Calls go through the generated client only
/// (getRules, updateRules, listPeople, invitePerson, removePerson, listConnections, addEntity).
/// Rights come from `Me.rights`, never decided here.
@MainActor @Observable
final class RulesPeopleModel {
    enum Status: Equatable { case loading, ready, failed(String) }
    enum Panel: Equatable { case invite, chase, addEntity, remove(PersonView) }
    struct Notice: Equatable { enum Kind { case done, problem }; let text: String; let kind: Kind }

    var status: Status
    var me: Me?
    /// The entity chosen on this screen; nil = the route's entity, else the first in scope.
    var chosenEntityId: String?
    var rules: GetRulesResponse?
    var people: [PersonView]
    var peopleError: String?
    var links: [ListConnectionsResponseEntitiesItem] = []
    var panel: Panel?
    var saving = false
    var notice: Notice?
    /// A panel's own problem line (shown inside the panel, which stays open).
    var panelError: String?
    var invite = RulesInviteDraft()
    var newEntityName = ""
    var chaseEvery = 5
    var chaseHandOver = 14

    let api: TrampClient
    let routeEntityId: String?
    /// Reads `Me` again after a change that moves it (a new entity). The screen gives the session's.
    var reloadMe: () async -> Me? = { nil }

    init(api: TrampClient, entityId: String? = nil, me: Me? = nil, status: Status = .loading,
         rules: GetRulesResponse? = nil, people: [PersonView] = []) {
        self.api = api
        self.routeEntityId = entityId
        self.me = me
        self.status = status
        self.rules = rules
        self.people = people
    }

    var entityId: String? { chosenEntityId ?? routeEntityId ?? me?.entitiesInScope.first?.id }
    var entities: [MeEntitiesInScopeItem] { me?.entitiesInScope ?? [] }
    var entityName: String { entities.first { $0.id == entityId }?.name ?? wordSingular }
    var wordSingular: String { me?.organisation.entityWord.singular ?? "Company" }
    var wordPlural: String { me?.organisation.entityWord.plural ?? "Companies" }
    var loneMode: Bool { rules?.loneMode ?? me?.loneMode ?? false }

    func can(_ right: String) -> Bool { me?.rights[right] == true }
    var canChangeRules: Bool { can("change_rules") }
    var canInvite: Bool { can("invite_person") }
    var canRemove: Bool { can("remove_person") }
    var canAddEntity: Bool { can("add_entity") }

    var shownPeople: [PersonView] {
        guard let id = entityId else { return [] }
        return RulesPeopleRules.people(of: id, in: people)
    }

    func link(_ kind: ConnectionViewKind, of entityId: String) -> ConnectionView? {
        links.first { $0.entity.id == entityId }?.connections.first { $0.kind == kind }
    }

    /// Reads the three answers together (no waterfall). The rules decide the screen; people and
    /// links failing leave their own section with the reason. What is on screen stays while it runs.
    func load() async {
        guard let id = entityId else { status = .failed(ErrorWording.text(for: "not_found")); return }
        if rules?.entityId != id { status = .loading }
        async let r = api.getRules(entityId: id)
        async let p = api.listPeople()
        async let c = api.listConnections()
        do {
            rules = try await r
            status = .ready
        } catch {
            if rules?.entityId == id { notice = .init(text: Self.wording(error), kind: .problem) }
            else { rules = nil; status = .failed(Self.wording(error)) }
        }
        do { people = try await p.people; peopleError = nil } catch { peopleError = Self.wording(error) }
        links = (try? await c.entities) ?? links
    }

    /// Shows another entity's rules (the entity rows and the more menu).
    func choose(_ id: String) async {
        guard id != entityId else { return }
        chosenEntityId = id
        notice = nil
        await load()
    }

    static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
