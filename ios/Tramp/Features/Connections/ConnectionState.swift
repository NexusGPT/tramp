import SwiftUI

/// The state word with its dot (drawing `.dotl`): green Live, amber Ends soon, red Ended, grey otherwise.
struct SourceStateLabel: View {
    let state: ConnectionViewState

    var body: some View {
        HStack(spacing: 5) {
            Circle().frame(width: 6, height: 6)
            Text(ConnectionsText.stateWord(state)).font(TrampFont.font(11, .medium, relativeTo: .caption)).lineLimit(1)
        }
        .foregroundColor(color)
        .fixedSize()
    }

    private var color: Color {
        let kind: StateTag.Kind
        switch state {
        case .connected: kind = .ok
        case .endsSoon: kind = .waiting
        case .expired: kind = .late
        case .notConnected, .notAvailable: return TrampColor.muted
        }
        guard let h = kind.hex else { return TrampColor.muted }
        return .trampDynamic(light: h.1, dark: h.3)
    }
}

/// The orange strip: what happens if nobody acts, and the one button that acts.
struct ActionStrip: View {
    let line: String
    let button: String?
    let busy: Bool
    let act: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let ink = Color.trampDynamic(light: "7A4800", dark: "FFC247")
        // Side by side as drawn; stacked at the accessibility sizes so the line never breaks per word.
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
                                                  : AnyLayout(HStackLayout(spacing: 10))
        layout {
            Text(line).font(TrampFont.font(12.5, .regular, relativeTo: .footnote)).foregroundColor(ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let button {
                Button(action: act) {
                    Group {
                        if busy { ProgressView().tint(TrampColor.ink) } else { Text(button) }
                    }
                    .font(TrampFont.font(12.5, .medium, relativeTo: .footnote))
                    .foregroundColor(TrampColor.ink)
                    .padding(.horizontal, 14)
                    .frame(minWidth: 72, minHeight: 34)
                    .background(Capsule().fill(TrampColor.cyan))
                    .frame(minHeight: TrampMetrics.minTap)
                    .contentShape(Rectangle())
                }
                .buttonStyle(TrampPressStyle())
                .disabled(busy)
                .accessibilityLabel(button)
                .accessibilityIdentifier(button == ConnectionsText.renew ? A11yID.Connections.renew : A11yID.Connections.connect)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 5)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous)
            .fill(Color.trampDynamic(light: "FFF1D6", dark: "2B2110")))
    }
}
