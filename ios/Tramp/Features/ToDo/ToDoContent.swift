import SwiftUI

/// The To do screen drawn from one contract answer (mockup #zs1, top to bottom): header, filter (two or
/// more entities), the waiting amount, the three actions, the matched card, "Needs you", "Up next".
/// No service call here: ToDoScreen loads, this view only shows, so previews and snapshots use it as is.
struct ToDoContent: View {
    let todo: GetTodoResponse
    let greeting: String
    /// The line over a list that is not fresh (offline, or a refresh that failed).
    var notice: (text: String, offline: Bool)?
    var filter: ToDoEntityFilter?
    var actions: [ToDoActions.Action]
    var open: (AppRoute) -> Void
    @State private var showAll = false
    @Environment(\.dynamicTypeSize) private var typeSize

    private static let shownRows = 3
    private static let tones: [Orb.Tone] = [.orange, .violet, .cyan, .red, .amber, .green]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ToDoHeader(person: todo.person, greeting: greeting, entities: filter).padding(.top, 13)
            if let notice { ToDoNoticeLine(text: notice.text, isOffline: notice.offline).padding(.top, 14) }
            if let filter { filter.padding(.top, 12) }
            waiting.padding(.top, notice == nil && filter == nil ? 39 : 24)
            ToDoActions(actions: actions).padding(.top, 31)
            if todo.items.isEmpty {
                ToDoDoneCard().padding(.top, 31)
                matched.padding(.top, 16)
            } else {
                matched.padding(.top, 31)
                SectionHeader(title: "Needs you", linkTitle: hasMore && !showAll ? "See all" : nil) { showAll = true }
                    .accessibilityIdentifier(ToDoID.seeAll)
                    .padding(.top, 20).padding(.bottom, 6).padding(.horizontal, 2)
                stageGrid
                SectionHeader(title: "Up next", linkTitle: moreTitle) { withAnimation { showAll.toggle() } }
                    .accessibilityIdentifier(ToDoID.more)
                    .padding(.top, 20).padding(.bottom, 6).padding(.horizontal, 2)
                rows
            }
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
        .padding(.bottom, 40)
    }

    private var hasMore: Bool { todo.items.count > Self.shownRows }
    private var moreTitle: String? {
        guard hasMore else { return nil }
        return showAll ? "Show less" : "\(todo.items.count - Self.shownRows) more"
    }

    private var waiting: some View {
        let count = ToDoText.itemCount(todo.waiting.count)
        return HeroAmount(label: "Waiting on you", emphasis: count, cents: todo.waiting.total.cents,
                          lateText: ToDoText.late(todo.waiting.lateCount),
                          note: ToDoText.oldest(paidOn: todo.waiting.oldestPaidOn, today: todo.today),
                          amountIdentifier: A11yID.ToDo.waitingTotal)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Waiting on you · \(count)")
            .accessibilityIdentifier(A11yID.ToDo.waitingCount)
    }

    private var matched: some View {
        ToDoMatchedCard(share: todo.matched, lateCount: todo.waiting.lateCount) { open(ShellTab.matched.root) }
    }

    @ViewBuilder private var stageGrid: some View {
        let models = todo.cards.map { ToDoCardModel($0, items: todo.items) }
        if typeSize.isAccessibilitySize {
            // One card a row, so no amount or word is ever cut.
            VStack(spacing: 16) { ForEach(models) { ToDoStageCard(model: $0, open: open) } }
        } else {
            twoColumns(models)
        }
    }

    private func twoColumns(_ models: [ToDoCardModel]) -> some View {
        Grid(horizontalSpacing: 16, verticalSpacing: 16) {
            ForEach(Array(stride(from: 0, to: models.count, by: 2)), id: \.self) { start in
                GridRow {
                    ToDoStageCard(model: models[start], open: open)
                    if start + 1 < models.count { ToDoStageCard(model: models[start + 1], open: open) }
                }
            }
        }
        // Each row of cards takes the height of its taller card, never more.
        .fixedSize(horizontal: false, vertical: true)
    }

    private var rows: some View {
        let models = todo.items.map { ToDoRowModel($0) }
        let shown = showAll ? models : Array(models.prefix(Self.shownRows))
        return VStack(spacing: 13) {
            ForEach(Array(shown.enumerated()), id: \.element.id) { index, row in
                Button { open(row.route) } label: {
                    CardRow {
                        ItemRow(title: row.title, detail: row.detail, cents: row.cents, status: row.status,
                                statusKind: row.statusKind, orbTone: Self.tones[index % Self.tones.count])
                    }
                }
                .buttonStyle(TrampPressStyle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(row.accessibilityLabel)
                .accessibilityAddTraits(.isButton)
                .accessibilityIdentifier(A11yID.ToDo.row)
            }
        }
    }
}
