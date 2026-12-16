import SwiftUI

/// Rules and people (AppRoute.rulesPeople, behind More): the shown entity's second-approval threshold
/// and who approves, its chase rhythm, the organisation's entities and the people of the entity.
/// Approved drawings: mockups/tramp-12-screens.html#zs12 and mockups/org-parts.html#o4. Only a finance
/// lead changes rules; the screen shows what `Me.rights` allows and never decides a right itself.
struct RulesPeopleScreen: View {
    let entityId: String?
    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(Session.self) private var session

    init(entityId: String? = nil) {
        self.entityId = entityId
    }

    var body: some View {
        RulesPeopleHost(api: api, entityId: entityId, session: session, router: router)
            .accessibilityIdentifier(A11yID.Rules.screen)
    }
}

/// Owns the model, created once with the environment's client, so the first frame already has it.
private struct RulesPeopleHost: View {
    @State private var model: RulesPeopleModel
    let session: Session
    let router: Router

    init(api: TrampClient, entityId: String?, session: Session, router: Router) {
        let m = RulesPeopleModel(api: api, entityId: entityId, me: session.me)
        m.reloadMe = { [session] in await session.loadMe(); return session.me }
        _model = State(initialValue: m)
        self.session = session
        self.router = router
    }

    var body: some View {
        RulesPeopleContent(model: model, onBack: { RulesPeopleNavigation.back(router) })
            .task(id: session.me?.person.id) {
                if let me = session.me { model.me = me }
                if model.me != nil { await model.load() }
            }
            .refreshable { await model.load() }
    }
}

/// Where the back button goes.
@MainActor
enum RulesPeopleNavigation {
    /// The screen is its own tab's root (opened from More): back returns to To do; pushed, it pops.
    static func back(_ router: Router) {
        if router.path(router.tab).isEmpty { router.select(.toDo) } else { router.back() }
    }
}

/// The screen over its ground, with the open panel on top. Takes a model so previews and snapshot
/// tests can seed any state.
struct RulesPeopleContent: View {
    @Bindable var model: RulesPeopleModel
    var onBack: () -> Void = {}

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                VStack(spacing: 0) {
                    RulesBar(model: model, onBack: onBack)
                    if let notice = model.notice { RulesNotice(notice: notice).padding(.top, TrampMetrics.Space.l) }
                    main
                }
                .padding(.horizontal, TrampMetrics.screenMargin)
                .padding(.bottom, 100) // clear of the floating pill
            }
            .blur(radius: model.panel == nil ? 0 : 8)
            .allowsHitTesting(model.panel == nil)
            if model.panel != nil {
                Color.black.opacity(0.28).ignoresSafeArea().onTapGesture { model.closePanel() }
                    .accessibilityHidden(true)
                panel.transition(.move(edge: .bottom))
            }
        }
        .animation(.easeOut(duration: 0.22), value: model.panel).hidesPill(model.panel != nil) // no pill over Save
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
    }

    @ViewBuilder private var panel: some View {
        switch model.panel {
        case .invite: RulesInvitePanel(model: model)
        case .chase: RulesChasePanel(model: model)
        case .addEntity: RulesEntityPanel(model: model)
        case .remove(let p): RulesRemovePanel(model: model, person: p)
        case nil: EmptyView()
        }
    }

    @ViewBuilder private var main: some View {
        switch model.status {
        case .loading: RulesLoading()
        case .failed(let text): RulesFailed(text: text) { Task { await model.load() } }
        case .ready:
            if let rules = model.rules { ready(rules) }
        }
    }

    private func ready(_ rules: GetRulesResponse) -> some View {
        VStack(spacing: 0) {
            if !model.canChangeRules { RulesReadOnlyLine().padding(.top, TrampMetrics.Space.l) }
            RulesThresholdCard(rules: rules, people: model.people, meId: model.me?.person.id,
                               editable: model.canChangeRules) { cents in Task { await model.saveThreshold(cents) } }
                .padding(.top, 18)
            RulesChaseCard(every: rules.remindEveryDays, handOver: rules.handOverAfterDays,
                           editable: model.canChangeRules) { model.open(.chase) }
                .padding(.top, 14)
            if model.entities.count > 1 || model.canAddEntity {
                RulesEntitiesSection(model: model).padding(.top, 16)
            }
            RulesPeopleSection(model: model).padding(.top, 16)
        }
    }
}
