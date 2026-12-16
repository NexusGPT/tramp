import SwiftUI

/// A copy of tramp with no Nexus account (org-parts #o5): it says so plainly and offers no bank or
/// mailbox link. Drawn differences, reported to the lead: the drawing's "12 this month" on the files
/// row has no field in `listConnections`, so no count shows; its "Connect banks and mailboxes" card has
/// no route in the contract, so it is left out rather than shipped as a button that does nothing.
struct FilesOnlyCards: View {
    var body: some View {
        VStack(spacing: 14) {
            TrampCard(cornerRadius: 22, padding: TrampMetrics.Space.l) {
                HStack(alignment: .top, spacing: 12) {
                    tile(.camera, size: 36, radius: 11)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(ConnectionsText.offlineTitle)
                            .font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                        Text(ConnectionsText.offlineBody)
                            .font(TrampFont.font(12.5, .regular, relativeTo: .footnote)).foregroundColor(TrampColor.muted)
                            .lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier(A11yID.Connections.filesOnly)

            TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
                HStack(spacing: 12) {
                    tile(.upload, size: 44, radius: 14)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(ConnectionsText.filesTitle)
                            .font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                        Text(ConnectionsText.filesDetail).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func tile(_ icon: TrampIconName, size: CGFloat, radius: CGFloat) -> some View {
        TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall)
            .foregroundColor(TrampColor.text)
            .frame(width: size, height: size)
            .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(TrampColor.cardSecondary))
            .accessibilityHidden(true)
    }
}
