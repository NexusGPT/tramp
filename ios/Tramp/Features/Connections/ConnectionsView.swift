import SwiftUI

/// The Connections screen without its wiring (drawing #s13): the title with Read again, the summary
/// ("4 of 4 sources send data"), then each company's bank and mailbox. Without a Nexus account it reads
/// "Photos and files only" and offers no bank or mailbox link (org-parts #o5). Loading, failure and
/// empty render here.
struct ConnectionsView: View {
    struct Actions {
        var act: (ConnectionView, String) -> Void = { _, _ in }
        var retry: () -> Void = {}
    }

    let model: ConnectionsModel
    var actions = Actions()

    var body: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    topBar
                    content
                }
                .padding(.horizontal, TrampMetrics.screenMargin)
                .padding(.bottom, 24)
            }
            .refreshable { await model.load() }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Connections.screen)
    }

    private var topBar: some View {
        HStack {
            Text(ConnectionsText.title).font(TrampType.screenTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            RoundIconButton(icon: .refresh, label: ConnectionsText.refresh, diameter: 40, action: actions.retry)
                .accessibilityIdentifier(A11yID.Connections.refresh)
        }
        .padding(.top, 13)
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            ConnectionsSkeleton().padding(.top, 18)
        case .failed(let words):
            notice(words, retry: true).padding(.top, 18)
        case .ready(let list) where list.dataMode == .photosAndFilesOnly:
            FilesOnlyCards().padding(.top, 14)
        case .ready(let list):
            if list.entities.isEmpty {
                notice(ConnectionsText.empty, retry: false).padding(.top, 18)
            } else {
                SummaryCard(list: list, now: model.now()).padding(.top, 18)
                    .opacity(model.isReloading ? 0.7 : 1)
            }
            ForEach(list.entities, id: \.entity.id) { group in
                Text(group.entity.name.uppercased())
                    .font(TrampType.label).tracking(TrampType.labelTracking).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(EdgeInsets(top: 22, leading: 4, bottom: 10, trailing: 4))
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier(A11yID.Connections.company)
                VStack(spacing: 10) {
                    ForEach(group.connections, id: \.id) { c in
                        ConnectionCard(connection: c, busy: model.busyId == c.id,
                                       error: model.actionError?.id == c.id ? model.actionError?.words : nil,
                                       act: { actions.act(c, group.entity.id) })
                    }
                }
            }
        }
    }

    private func notice(_ words: String, retry: Bool) -> some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                Text(words).font(TrampType.body).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(retry ? A11yID.Connections.error : A11yID.Connections.empty)
                if retry {
                    TrampButton(title: ConnectionsText.retry, icon: .refresh, kind: .secondary, action: actions.retry)
                        .accessibilityIdentifier(A11yID.Connections.retry)
                }
            }
        }
    }
}
