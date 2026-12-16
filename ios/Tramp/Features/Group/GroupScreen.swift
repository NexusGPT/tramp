import SwiftUI

/// Group (AppRoute.group, in the More menu only with two or more entities): every centre of the
/// organisation at once for parent finance and the accountant. Reads `getGroup`; the month chip
/// downloads one centre's zip (`exportMonth`); a row opens that centre's To do; Renew opens Connections.
struct GroupScreen: View {
    let month: String?
    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(Session.self) private var session

    init(month: String? = nil) {
        self.month = month
    }

    var body: some View {
        GroupHost(api: api, month: month, me: session.me,
                  open: { router.open(.toDo(entityId: $0)) },
                  renew: { router.open(.connections) })
            .accessibilityIdentifier(A11yID.Group.screen)
    }
}

/// Owns the model, created once with the environment's client, so the first frame already has it.
private struct GroupHost: View {
    @State private var model: GroupModel
    let me: Me?
    let open: (String) -> Void
    let renew: () -> Void

    init(api: TrampClient, month: String?, me: Me?, open: @escaping (String) -> Void, renew: @escaping () -> Void) {
        _model = State(initialValue: GroupModel(api: api, month: month))
        self.me = me
        self.open = open
        self.renew = renew
    }

    var body: some View {
        GroupContent(model: model, me: me, open: open, renew: renew)
            .task { await model.reload() }
            .refreshable { await model.reload() }
    }
}

/// The screen over its ground. Takes a model so previews and snapshot tests can seed any state.
struct GroupContent: View {
    @Bindable var model: GroupModel
    let me: Me?
    var open: (String) -> Void = { _ in }
    var renew: () -> Void = {}
    @Environment(\.openURL) private var openURL

    private var kindWord: (singular: String, plural: String)? {
        me.map { ($0.organisation.entityWord.singular, $0.organisation.entityWord.plural) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                GroupHeader(me: me, month: model.shown?.month, entities: model.rows.map(\.entity),
                            canDownload: me?.rights["export_month"] ?? true) { entity in
                    Task { if let url = await model.download(entity) { openURL(url) } }
                }
                .padding(.top, 13)
                GroupExportLine(export: model.export, monthName: model.shown.map { GroupText.monthName($0.month) } ?? "",
                                open: { openURL($0) })
                if let group = model.shown {
                    loaded(group)
                } else if model.notShown {
                    GroupNotShown(organisation: me?.organisation.name)
                } else if let text = model.errorText {
                    GroupFailure(text: text) { Task { await model.reload() } }
                } else {
                    GroupSkeleton()
                }
            }
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
    }

    @ViewBuilder private func loaded(_ group: GetGroupResponseShown) -> some View {
        if let text = model.errorText { GroupFailureLine(text: text) { Task { await model.reload() } } }
        VStack(alignment: .leading, spacing: 0) {
            GroupHero(group: group, kindWord: kindWord).padding(.top, 20)
            SectionHeader(title: kindWord?.plural ?? "Entities",
                          linkTitle: model.order == .late ? "By late items" : "By amount",
                          action: model.toggleOrder)
                .accessibilityIdentifier(GroupID.sort)
                .padding(.top, 18)
            LazyVStack(spacing: 10) {
                ForEach(model.rows, id: \.entity.id) { item in
                    GroupRow(item: item, color: GroupPalette.color(of: item.entity.id, in: group),
                             open: { open(item.entity.id) }, renew: renew)
                }
            }
        }
        .opacity(model.load == .loading ? 0.55 : 1)
        .animation(.easeOut(duration: 0.2), value: model.load)
    }
}

#if DEBUG
#Preview("Group · loading") {
    GroupContent(model: GroupModel(
        api: TrampClient(baseURL: LaunchConfig.localService, token: { nil }, signedOut: {}), month: "2026-11"),
        me: nil)
}
#endif
