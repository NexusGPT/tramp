import SwiftUI

/// A small state label in the web look (`.wl .tag`, height 24, no shadow): grey by default, the selection
/// ink for "You", and a pale ground with its own ink for late, waiting and done. The word always carries
/// the state; the colour only repeats it. Red is for late only.
struct StateTag: View {
    enum Kind {
        case neutral, late, waiting, ok, cyan

        /// The token pair of the tag: (ground, ink). `.cyan` is the selection ink, kept under its old name.
        var tokens: (ground: String, ink: String) {
            switch self {
            case .neutral: return ("chip", "mu")
            case .late: return ("latebg", "late")
            case .waiting: return ("waitbg", "waittx")
            case .ok: return ("okbg", "ok")
            case .cyan: return ("sel", "seltx")
            }
        }

        var ground: Color { Self.color(tokens.ground) }
        var ink: Color { Self.color(tokens.ink) }

        /// (light ground, light ink, dark ground, dark ink) as `RRGGBB`, for the screens that tint their own
        /// parts with a tag's colours. Nil for `.neutral`: those screens keep their own neutral.
        var hex: (String, String, String, String)? {
            if self == .neutral { return nil }
            let g = tokens.ground, i = tokens.ink
            return (TrampTokens.hex(g, dark: false) ?? "", TrampTokens.hex(i, dark: false) ?? "",
                    TrampTokens.hex(g, dark: true) ?? "", TrampTokens.hex(i, dark: true) ?? "")
        }

        private static func color(_ token: String) -> Color {
            guard let pair = TrampTokens.pair(token) else { return TrampColor.muted }
            return .trampDynamic(light: pair.light, dark: pair.dark)
        }
    }

    let text: String
    var kind: Kind = .neutral
    var icon: TrampIconName?

    var body: some View {
        HStack(spacing: 5) {
            if let icon { TrampIcon(name: icon, size: 12) }
            Text(text).font(TrampType.caption).lineLimit(1)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: TrampMetrics.Size.tag)
        .foregroundColor(kind.ink)
        .background(Capsule().fill(kind.ground))
        .fixedSize(horizontal: true, vertical: false)
    }
}

/// A state as a dot and a word (`.wl .cardrow .r>.late::before`): a 6-point dot, then the word. Late is the
/// red word on a red dot; waiting and done are grey words after an amber or green dot; neutral is the word
/// alone. The word is the state; the dot only repeats it.
struct StateLabel: View {
    enum Kind { case late, waiting, ok, neutral }

    let text: String
    var kind: Kind = .neutral

    var body: some View {
        HStack(spacing: 6) {
            if let dot { Circle().fill(dot).frame(width: TrampMetrics.Size.stateDot, height: TrampMetrics.Size.stateDot) }
            Text(text).font(TrampType.caption).foregroundColor(kind == .late ? TrampColor.late : TrampColor.muted)
                .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }

    private var dot: Color? {
        switch kind {
        case .late: return TrampColor.late
        case .waiting: return TrampColor.waitDot
        case .ok: return TrampColor.ok
        case .neutral: return nil
        }
    }
}
