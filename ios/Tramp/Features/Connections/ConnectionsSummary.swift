import SwiftUI

/// "4 of 4 sources send data · Last read today, 09:12 · 1 to renew" (drawing `.stat`). The dot is
/// green when every source sends, amber when one does not; the words say it either way.
struct SummaryCard: View {
    let list: ListConnectionsResponse
    let now: Date
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let all = list.sourcesSending >= list.sourcesTotal
        let dot = all ? Color(trampHex: "22C55E") : Color(trampHex: "E5A100")
        TrampCard(cornerRadius: 20, padding: 15) {
            HStack(spacing: 12) {
                Circle().fill(dot).frame(width: 10, height: 10)
                    .background(Circle().fill(dot.opacity(0.18)).frame(width: 20, height: 20))
                    .padding(.horizontal, 2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(ConnectionsText.summary(list.sourcesSending, of: list.sourcesTotal))
                        .font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                    Text(ConnectionsText.lastRead(list.lastReadAt, now: now))
                        .font(TrampType.detail).foregroundColor(TrampColor.muted)
                    if typeSize.isAccessibilitySize && list.toRenew > 0 {
                        StateTag(text: ConnectionsText.toRenew(list.toRenew), kind: .waiting).padding(.top, 6)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !typeSize.isAccessibilitySize && list.toRenew > 0 {
                    StateTag(text: ConnectionsText.toRenew(list.toRenew), kind: .waiting)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(A11yID.Connections.summary)
    }
}

/// First paint while the list loads: the summary and two cards in the drawn shapes, no words.
struct ConnectionsSkeleton: View {
    var body: some View {
        VStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card.opacity(0.6)).frame(height: 70)
                .padding(.bottom, 32)
            ForEach([172, 160], id: \.self) { h in
                RoundedRectangle(cornerRadius: 24, style: .continuous).fill(TrampColor.card.opacity(0.6))
                    .frame(height: CGFloat(h))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the connections")
    }
}
