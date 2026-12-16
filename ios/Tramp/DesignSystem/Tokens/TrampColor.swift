import SwiftUI

/// The colours screens use, by role. Each one follows the light or dark appearance by itself.
/// The values live in `TrampTokens` (the web look of phone-web.js); this file only names their jobs.
/// One hue, one job: cyan is the main action, red is late, amber is waiting, green is paid or equal,
/// the one-hue ramp draws charts, and everything else is grey.
enum TrampColor {
    private static func token(_ name: String) -> Color {
        guard let pair = TrampTokens.pair(name) else { return .pink }
        return .trampDynamic(light: pair.light, dark: pair.dark)
    }

    private static func brand(_ name: String) -> Color {
        Color(hsl: TrampTokens.brandHSL[name] ?? HSL(300, 100, 50))
    }

    // Grounds and cards
    static let background = token("bg")
    static let card = token("card")
    /// The inset well under a document, and a quiet second card.
    static let cardSecondary = token("card2")
    static let pill = token("pill")
    /// A grey ground: initials, tiles, the open menu page, an empty bar.
    static let chip = token("chip")
    static let track = token("track")
    static let separator = token("li")
    /// The outline of a secondary button.
    static let separatorStrong = token("li2")
    /// The web look draws no glass: this is the plain card, kept for the screens that ask for it.
    static let glass = token("glass")
    static let hero = token("hero")
    static let heroMuted = token("heromu")

    // Text
    static let text = token("tx")
    static let muted = token("mu")
    /// The faintest grey; no text on the phone uses it.
    static let faint = token("fa")

    // Selection: a chosen chip or tag
    static let selection = token("sel")
    static let selectionText = token("seltx")

    // Menu: a white pill, the open page on a grey pill
    static let nav = token("nav")
    static let navOn = token("navon")
    static let navOnText = token("navontx")
    static let navOff = token("navoff")

    // States: a dot and a word; red only for late
    static let late = token("late")
    static let lateGround = token("latebg")
    static let wait = token("wait")
    static let waitGround = token("waitbg")
    static let waitText = token("waittx")
    static let waitDot = brand("waitDot")
    static let ok = token("ok")
    static let okGround = token("okbg")
    /// Former cyan text. The web look keeps cyan for the main action, so this is the selection ink.
    static let cyanText = token("cyText")

    // The main action, the same in both themes: cyan with ink on it
    static let cyan = brand("cy")
    static let cyanDeep = brand("cy2")
    static let ink = brand("ink")

    /// The one-hue data ramp of charts, first series first.
    static let chart: [Color] = ["s1", "s2", "s3", "s4", "s5"].map { token($0) }

    // The document drawn on a card: white paper with ink and grey marks in both themes, and the amber
    // edge of its stamp. Text on the paper takes the light pairs in both themes (the paper stays white).
    static let paper = brand("paper")
    static let paperInk = brand("paperInk")
    static let paperBar = brand("paperBar")
    static let paperLine = brand("paperLine")
    static let stampEdge = brand("stampEdge")

    // The old look's accents. The web look draws no coloured tile and no blob; these stay only so the
    // screens drawn in the old look still build, until the phone repair wave moves them to the roles above.
    static let orange = brand("or")
    static let violet = brand("vi")
    static let coral = brand("coral")
    /// Late in both themes: the web look has one red.
    static let red = token("late")
}

/// The card shadow of the web look, in both themes (`--shadow` of phone-web.js). Kept under its old name
/// so every `.trampCardShadow()` call takes the new grammar at once.
struct TrampCardShadow: ViewModifier {
    func body(content: Content) -> some View {
        content.modifier(TrampShadowModifier(step: .card))
    }
}

extension View {
    func trampCardShadow() -> some View { modifier(TrampCardShadow()) }
}
