import SwiftUI

/// The Bills screen without its wiring (drawing #s8): the title with search, the frosted hero, then
/// "Needs you" and the bills as a two-column grid. Loading, failure, empty and no-match render here.
struct BillsView: View {
    struct Actions {
        var open: (String) -> Void = { _ in }
        var photo: () -> Void = {}
        var file: () -> Void = {}
        var mailbox: () -> Void = {}
        var filter: () -> Void = {}
        var retry: () -> Void = {}
    }

    @Bindable var model: BillsModel
    var showsMailbox = true
    var actions = Actions()
    @State private var searching = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    topBar
                    if searching { searchField.padding(.top, 12) }
                    // One stack, so the gap applies once, not to each part of the content.
                    VStack(alignment: .leading, spacing: 0) { content }.padding(.top, 14)
                }
                .padding(.horizontal, TrampMetrics.screenMargin)
                .padding(.bottom, 24)
            }
            .refreshable { await model.load() }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Bills.screen)
    }

    private var topBar: some View {
        HStack {
            Text(BillsText.title).font(TrampType.screenTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            RoundIconButton(icon: searching ? .x : .search, label: BillsText.searchLabel, diameter: 40) {
                searching.toggle()
                if !searching { model.query = "" }
            }
            .accessibilityIdentifier(A11yID.Bills.search)
        }
        .padding(.top, 13)
    }

    private var searchField: some View {
        HStack(spacing: 8) {
            TrampIcon(name: .search, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.muted)
            TextField(BillsText.searchPrompt, text: $model.query)
                .font(TrampType.body).foregroundColor(TrampColor.text)
                .autocorrectionDisabled().textInputAutocapitalization(.never)
                .accessibilityIdentifier(A11yID.Bills.searchField)
        }
        .padding(.horizontal, 16)
        .frame(minHeight: TrampMetrics.minTap)
        .background(Capsule().fill(TrampColor.pill))
        .trampCardShadow()
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            BillsSkeleton()
        case .failed(let words):
            notice(words, id: A11yID.Bills.error, retry: true)
        case .ready(let list):
            BillsHero(list: list, waitingApprovals: model.waitingApprovals,
                      filterTitle: model.stage.map(BillsText.stageName) ?? BillsText.filter,
                      filterOn: model.stage != nil, showsMailbox: showsMailbox,
                      onPhoto: actions.photo, onFile: actions.file,
                      onMailbox: actions.mailbox, onFilter: actions.filter)
                .opacity(model.isReloading ? 0.7 : 1)
            addState
            SectionHeader(title: BillsText.sectionTitle).padding(.top, 28).padding(.horizontal, 2)
            grid(list).padding(.top, 12)
        }
    }

    @ViewBuilder
    private var addState: some View {
        if model.isAdding {
            StateTag(text: BillsText.adding, kind: .cyan, icon: .scanLine)
                .padding(.top, 12)
                .accessibilityIdentifier(A11yID.Bills.adding)
        } else if let error = model.addError {
            Text(error).font(TrampType.detail).foregroundColor(TrampColor.late)
                .padding(.top, 12)
                .accessibilityIdentifier(A11yID.Bills.error)
        }
    }

    @ViewBuilder
    private func grid(_ list: ListBillsResponse) -> some View {
        let items = model.visibleItems
        if list.items.isEmpty {
            notice(BillsText.emptyLine, id: A11yID.Bills.empty, retry: false)
        } else if items.isEmpty {
            notice(BillsText.noMatch, id: A11yID.Bills.empty, retry: false)
        } else {
            // Two columns as drawn; one at the accessibility text sizes, so no name or amount is cut.
            let columns = typeSize.isAccessibilitySize ? 1 : 2
            Grid(horizontalSpacing: 12, verticalSpacing: 12) {
                ForEach(Array(stride(from: 0, to: items.count, by: columns)), id: \.self) { start in
                    GridRow(alignment: .top) {
                        ForEach(start..<min(start + columns, items.count), id: \.self) { i in
                            BillCard(row: items[i], index: i) { actions.open(items[i].billId) }
                                .frame(maxHeight: .infinity, alignment: .top)
                        }
                        if columns == 2 && start + 1 >= items.count { Color.clear.gridCellUnsizedAxes([.horizontal, .vertical]) }
                    }
                }
            }
        }
    }

    private func notice(_ words: String, id: String, retry: Bool) -> some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                Text(words).font(TrampType.body).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(id)
                if retry {
                    TrampButton(title: BillsText.retry, icon: .refresh, kind: .secondary, action: actions.retry)
                        .accessibilityIdentifier(A11yID.Bills.retry)
                }
            }
        }
        .padding(.top, retry ? 0 : 8)
    }
}

/// The first paint while the bills load: the hero and two cards in the drawn shapes, no words.
struct BillsSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
                .fill(TrampColor.card.opacity(0.6)).frame(height: 252)
            HStack(spacing: 12) {
                ForEach(0..<2, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                        .fill(TrampColor.card.opacity(0.6)).frame(height: 181)
                }
            }
            .padding(.top, 40)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the bills")
    }
}
