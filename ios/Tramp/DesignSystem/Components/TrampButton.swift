import SwiftUI

/// The tramp buttons in the web look (`.wl .btn`, phone-web.js lines 45-47):
/// `.primary` is the one main action: cyan with ink text, a light top edge and the cyan glow.
/// `.secondary` is every other action: no fill, a 1-point line (`--li2`) round the pill.
/// `.ghost` is a text action in the text colour, no line ("Cancel").
/// `.regular` is 48 high and fills the width; `.compact` is the small in-card action (34 drawn, 12.5 type),
/// sized to its words, still with a 44-point tap area.
struct TrampButton: View {
    enum Kind { case primary, secondary, ghost }
    enum Size { case regular, compact }

    /// The drawn height of a compact action (`.btn` in a card row, phone-look.js: height 34, padding 0 14).
    static let compactHeight: CGFloat = 34

    let title: String
    var icon: TrampIconName?
    var kind: Kind = .primary
    var size: Size = .regular
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: size == .compact ? 6 : TrampMetrics.Space.s) {
                if let icon { TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall) }
                Text(title).font(size == .compact ? TrampType.chip : TrampType.rowTitle)
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
            .padding(.horizontal, size == .compact ? 14 : 18)
            .frame(maxWidth: size == .compact ? nil : .infinity,
                   minHeight: size == .compact ? Self.compactHeight : TrampMetrics.Size.button)
            .foregroundColor(kind == .primary ? TrampColor.ink : TrampColor.text)
            .background(ButtonGround(kind: kind))
            .padding(.vertical, size == .compact ? (TrampMetrics.minTap - Self.compactHeight) / 2 : 0)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
    }
}

/// The ground of a button: the cyan pill with its light top edge and glow, the outlined pill, or nothing.
private struct ButtonGround: View {
    let kind: TrampButton.Kind

    var body: some View {
        switch kind {
        case .primary:
            Capsule().fill(TrampColor.cyan)
                .overlay(Capsule().strokeBorder(LinearGradient(
                    stops: [.init(color: Color(hsl: TrampShadow.mainHighlight), location: 0),
                            .init(color: Color(hsl: TrampShadow.mainHighlight).opacity(0), location: 0.12)],
                    startPoint: .top, endPoint: .bottom), lineWidth: TrampShadow.mainHighlightY))
                .trampMainGlow()
        case .secondary:
            Capsule().strokeBorder(TrampColor.separatorStrong, lineWidth: 1)
        case .ghost:
            Color.clear
        }
    }
}
