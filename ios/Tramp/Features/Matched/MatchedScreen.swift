import SwiftUI

/// Matched (AppRoute.matched, the pill's third place): the month's matched share as a ring, the days still
/// missing an invoice as chips, then every payment of the month with its invoice state.
/// Reads `listMovements` through the generated client; a row opens that payment (Payment).
struct MatchedScreen: View {
    let entityId: String?
    let month: String?
    @Environment(\.api) private var api
    @Environment(Router.self) private var router

    init(entityId: String? = nil, month: String? = nil) {
        self.entityId = entityId
        self.month = month
    }

    var body: some View {
        MatchedHost(api: api, entityId: entityId, month: month,
                    open: { router.open(.payment(movementId: $0)) })
            .accessibilityIdentifier(A11yID.Matched.screen)
    }
}

/// Owns the model, created once with the environment's client, so the first frame already has it.
private struct MatchedHost: View {
    @State private var model: MatchedModel
    let open: (String) -> Void

    init(api: TrampClient, entityId: String?, month: String?, open: @escaping (String) -> Void) {
        _model = State(initialValue: MatchedModel(api: api, entityId: entityId, month: month,
                                                         today: ServiceDay.today ?? MatchedDates.today()))
        self.open = open
    }

    var body: some View {
        MatchedContent(model: model, open: open)
            .task { await model.reload() }
            .refreshable { await model.reload() }
    }
}

/// The screen over its ground. Takes a model so previews and snapshot tests can seed any state.
struct MatchedContent: View {
    @Bindable var model: MatchedModel
    var open: (String) -> Void = { _ in }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                MatchedTopBar(model: model)
                if model.searching { MatchedSearchField(model: model) }
                if let data = model.data {
                    loaded(data)
                } else if let text = model.errorText {
                    MatchedFailure(text: text) { Task { await model.reload() } }
                } else {
                    MatchedSkeleton()
                }
            }
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
    }

    @ViewBuilder private func loaded(_ data: ListMovementsResponse) -> some View {
        let monthName = MatchedDates.monthName(data.month)
        if let text = model.errorText { MatchedFailureLine(text: text) { Task { await model.reload() } } }
        VStack(alignment: .leading, spacing: 0) {
            MonthRing(percent: data.matched.percent,
                      label: (data.entity?.name ?? "All centres") + " · " + monthName,
                      caption: caption(data.matched, monthName: monthName))
                .padding(.top, 18)
                .accessibilityIdentifier(MatchedID.ring)
            MatchedChips(model: model)
            MatchedListHeader(count: model.isFiltered ? model.rows.count : nil)
            rows(data, monthName: monthName)
        }
        .opacity(model.load == .loading ? 0.55 : 1)
        .animation(.easeOut(duration: 0.2), value: model.load)
    }

    @ViewBuilder private func rows(_ data: ListMovementsResponse, monthName: String) -> some View {
        let shown = model.rows
        if shown.isEmpty {
            MatchedEmpty(filtered: model.isFiltered, query: model.searching ? model.query : "", monthName: monthName) {
                model.pick(day: nil)
                model.closeSearch()
            }
        } else {
            LazyVStack(spacing: TrampMetrics.Space.s) {
                ForEach(shown, id: \.movementId) { row in
                    MatchedRow(row: row, today: model.today) { open(row.movementId) }
                }
            }
        }
    }

    private func caption(_ share: MatchedShare, monthName: String) -> String {
        share.total == 0 ? "No payment in \(monthName) yet"
            : "\(share.matched) of \(share.total) payment\(share.total == 1 ? " has" : "s have") an invoice"
    }
}

#if DEBUG
#Preview("Matched · loading") {
    MatchedContent(model: MatchedModel(
        api: TrampClient(baseURL: LaunchConfig.localService, token: { nil }, signedOut: {}),
        entityId: nil, month: "2026-11", today: "2026-11-17"))
}
#endif
