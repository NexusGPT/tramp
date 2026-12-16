import SwiftUI

/// A primary and a secondary action side by side (1.5 : 1, mockup `.row-b`); stacked, primary first, at
/// accessibility text sizes so no label is ever broken inside a word. Generic, so a screen can pass its
/// own buttons with their journey identifiers (`TrampButton(...).accessibilityIdentifier("bill.approve")`).
struct TrampButtonPair<Primary: View, Secondary: View>: View {
    let primary: Primary
    let secondary: Secondary
    @Environment(\.dynamicTypeSize) private var typeSize

    init(primary: Primary, secondary: Secondary) {
        self.primary = primary
        self.secondary = secondary
    }

    init(@ViewBuilder primary: () -> Primary, @ViewBuilder secondary: () -> Secondary) {
        self.primary = primary()
        self.secondary = secondary()
    }

    var body: some View {
        if typeSize.isAccessibilitySize {
            VStack(spacing: 10) { primary; secondary }
        } else {
            GeometryReader { geo in
                HStack(spacing: 10) {
                    primary.frame(width: (geo.size.width - 10) * 0.6)
                    secondary.frame(maxWidth: .infinity)
                }
            }
            .frame(height: TrampMetrics.Size.button)
        }
    }
}

/// A round icon button in the web look (`.wl .rb`: the white card ground with the small raised shadow;
/// 44 or 40 drawn, always a 44-point tap area), with an optional dot in the late red for "something new".
struct RoundIconButton: View {
    let icon: TrampIconName
    let label: String
    var diameter: CGFloat = TrampMetrics.Size.roundButton
    var showsDot = false
    var action: () -> Void = {}

    var body: some View {
        Button(action: action) {
            TrampIcon(name: icon)
                .foregroundColor(TrampColor.text)
                .frame(width: diameter, height: diameter)
                .background(Circle().fill(TrampColor.card))
                .trampShadow(.raised)
                .overlay(alignment: .topTrailing) {
                    if showsDot {
                        Circle().fill(TrampColor.late).frame(width: 8, height: 8)
                            .overlay(Circle().stroke(TrampColor.card, lineWidth: 2))
                            .offset(x: -diameter * 0.25 + 4, y: diameter * 0.23 - 4)
                    }
                }
                .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap)
                .contentShape(Circle())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityLabel(label)
    }
}
