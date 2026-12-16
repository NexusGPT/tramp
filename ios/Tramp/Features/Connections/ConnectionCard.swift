import SwiftUI

/// One bank or mailbox (drawing `.src`): the real logo, the name and account, the state word; then for a
/// bank the 90-day access meter, for a mailbox the invoices found per week; and an orange strip with
/// Renew or Connect when the link needs the person.
struct ConnectionCard: View {
    let connection: ConnectionView
    var busy = false
    var error: String?
    var act: () -> Void = {}
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: 0) {
                header
                if connection.kind == .bank, let left = connection.daysLeft, let total = connection.daysTotal {
                    AccessMeter(daysLeft: left, daysTotal: total, state: connection.state).padding(.top, 14)
                }
                if connection.kind == .mailbox, let weeks = connection.weeklyFound, !weeks.isEmpty {
                    WeekBars(counts: weeks).padding(.top, 14)
                }
                if connection.kind == .mailbox, let found = connection.invoicesFoundThisMonth {
                    Text(ConnectionsText.invoicesFound(found))
                        .font(TrampType.detail).foregroundColor(TrampColor.muted).padding(.top, 8)
                }
                if let line = ConnectionsText.actionLine(connection) {
                    ActionStrip(line: line, button: ConnectionsModel.action(for: connection), busy: busy, act: act)
                        .padding(.top, 14)
                }
                if let error {
                    Text(error).font(TrampType.detail).foregroundColor(TrampColor.late)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 10)
                        .accessibilityIdentifier(A11yID.Connections.error)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Connections.source)
    }

    @ViewBuilder
    private var header: some View {
        let state = SourceStateLabel(state: connection.state)
        HStack(alignment: .center, spacing: 12) {
            ConnectionLogo(provider: connection.provider)
            VStack(alignment: .leading, spacing: 2) {
                Text(ConnectionsText.sourceTitle(connection))
                    .font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                Text(ConnectionsText.sourceDetail(connection))
                    .font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                if typeSize.isAccessibilitySize { state.padding(.top, 4) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !typeSize.isAccessibilitySize { state }
        }
        .accessibilityElement(children: .combine)
    }
}
