import SwiftUI

/// The shadows of the web look (phone-web.js lines 9 and 15: `--sh1`, `--shadow`, `--sh3`; line 45: the
/// main action; line 91: the document well), in both themes. Three steps of elevation, each step farther
/// and softer: `raised` for small white controls on a card (chips, round buttons), `card` for every card,
/// `floating` for what sits above the page (the menu, sheets, the document paper).
/// Values are kept in CSS terms (offset and blur in points); SwiftUI's shadow radius is half the CSS blur.
enum TrampShadow {
    struct Layer: Equatable {
        let y: CGFloat
        let blur: CGFloat
        let color: HSL

        init(y: CGFloat, blur: CGFloat, _ color: HSL) {
            self.y = y
            self.blur = blur
            self.color = color
        }

        /// The SwiftUI shadow radius that draws this CSS blur.
        var radius: CGFloat { blur / 2 }
    }

    enum Step: String, CaseIterable {
        case raised = "sh1"
        case card = "shadow"
        case floating = "sh3"
    }

    /// CSS name → layers in light and in dark. One entry per line (Check/tokens-check.mjs reads them).
    static let table: [String: (light: [Layer], dark: [Layer])] = [
        "sh1": (light: [Layer(y: 1, blur: 2, HSL(220, 40, 20, 0.08))], dark: [Layer(y: 1, blur: 2, HSL(225, 60, 1, 0.5))]),
        "shadow": (light: [Layer(y: 1, blur: 2, HSL(220, 40, 20, 0.06)), Layer(y: 8, blur: 24, HSL(220, 40, 20, 0.07))], dark: [Layer(y: 1, blur: 2, HSL(225, 60, 1, 0.45)), Layer(y: 8, blur: 24, HSL(225, 60, 1, 0.4))]),
        "sh3": (light: [Layer(y: 1, blur: 2, HSL(220, 40, 20, 0.04)), Layer(y: 16, blur: 40, HSL(220, 40, 20, 0.16))], dark: [Layer(y: 1, blur: 2, HSL(225, 60, 1, 0.3)), Layer(y: 16, blur: 40, HSL(225, 60, 1, 0.55))]),
        "mainGlow": (light: [Layer(y: 1, blur: 2, HSL(190, 80, 30, 0.3)), Layer(y: 8, blur: 20, HSL(190, 80, 55, 0.35))], dark: [Layer(y: 1, blur: 2, HSL(190, 80, 30, 0.3)), Layer(y: 8, blur: 20, HSL(190, 80, 55, 0.35))]),
    ]

    /// The main action's top inner highlight: a 1-point line of this colour along the inside top edge.
    static let mainHighlight = HSL(188, 100, 86)
    static let mainHighlightY: CGFloat = 1

    /// The document well's inner shadow, the same in both themes (the drawing sets no dark value).
    static let wellInset = Layer(y: 2, blur: 2, HSL(220, 40, 20, 0.07))

    static func layers(_ step: Step, dark: Bool) -> [Layer] {
        layers(named: step.rawValue, dark: dark)
    }

    static func layers(named name: String, dark: Bool) -> [Layer] {
        guard let entry = table[name] else { return [] }
        return dark ? entry.dark : entry.light
    }
}

/// The faint glow at the top of the page (`--aur`, phone-web.js lines 11 and 17; drawn by
/// `.wl .screen::before` at line 20): three soft spots of colour over the top 320 points, at opacity 0.45.
/// It sits behind the page's first card; text sits on cards, not on the glow.
enum TrampGlow {
    static let light: [HSL] = [HSL(188, 93, 70, 0.5), HSL(247, 100, 74, 0.26), HSL(336, 100, 80, 0.24)]
    static let dark: [HSL] = [HSL(188, 93, 70, 0.22), HSL(247, 100, 74, 0.2), HSL(336, 100, 70, 0.12)]
    static let opacity: Double = 0.45
    static let height: CGFloat = 320
    /// Each spot: its size in points and its centre as a fraction of the glow box (x of the width, y of
    /// the height; negative y sits above the top edge). The colour fades out at 70% of the spot.
    static let spots: [(width: CGFloat, height: CGFloat, x: Double, y: Double)] = [
        (420, 240, 0.10, -0.10), (380, 260, 0.60, -0.16), (300, 220, 1.00, -0.08),
    ]
    static let fadeStop: Double = 0.7
}

/// Draws one step of the shadow scale, in the theme of the view.
struct TrampShadowModifier: ViewModifier {
    let layers: (Bool) -> [TrampShadow.Layer]
    @Environment(\.colorScheme) private var scheme

    init(step: TrampShadow.Step) { layers = { TrampShadow.layers(step, dark: $0) } }
    init(named name: String) { layers = { TrampShadow.layers(named: name, dark: $0) } }

    func body(content: Content) -> some View {
        let list = layers(scheme == .dark)
        let first = list.first, second = list.dropFirst().first
        return content
            .shadow(color: Color(hsl: first?.color ?? HSL(0, 0, 0, 0)), radius: first?.radius ?? 0, y: first?.y ?? 0)
            .shadow(color: Color(hsl: second?.color ?? HSL(0, 0, 0, 0)), radius: second?.radius ?? 0, y: second?.y ?? 0)
    }
}

extension View {
    /// One step of the web look's shadow scale.
    func trampShadow(_ step: TrampShadow.Step) -> some View { modifier(TrampShadowModifier(step: step)) }

    /// The two drop layers under the cyan main action.
    func trampMainGlow() -> some View { modifier(TrampShadowModifier(named: "mainGlow")) }
}
