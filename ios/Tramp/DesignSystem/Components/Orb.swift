import SwiftUI

/// An initials circle in the web look (`.wl .orb, .wl .ava`): the grey chip ground with muted letters,
/// one grey for every supplier and person, no tint, no outline. The person who acts now carries a
/// 2-point ring in the text colour (`.wl .appr .st.now .ava`).
struct Orb: View {
    /// The tones of the approved phone look. The web look draws every initials circle in one grey, so a
    /// tone no longer changes the drawing; the parameter stays so the screens that pass one still build.
    enum Tone: Int, CaseIterable {
        case orange, violet, cyan, red, amber, green

        /// The circle's ground and letters: the one grey of the web look, whatever the tone.
        var background: Color { TrampColor.chip }
        var letters: Color { TrampColor.muted }

        /// The same name always gets the same tone (kept for callers that group by tone).
        static func forName(_ name: String) -> Tone {
            let sum = name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
            return Tone(rawValue: sum % Tone.allCases.count) ?? .cyan
        }
    }

    let initials: String
    var tone: Tone = .cyan
    var size: CGFloat = TrampMetrics.Size.orb
    /// The person who acts now (Bill screen, approval steps).
    var highlighted = false

    /// The two initials of a name ("Garage Nordique" → "GN", "Prolinea" → "PR").
    static func initials(of name: String) -> String {
        let words = name.split(whereSeparator: { !$0.isLetter && !$0.isNumber })
        if words.count >= 2 { return (String(words[0].prefix(1)) + String(words[1].prefix(1))).uppercased() }
        return String(name.filter { $0.isLetter }.prefix(2)).uppercased()
    }

    var body: some View {
        Text(initials)
            .font(TrampFont.font(size * 13 / 44, .semibold, relativeTo: .footnote))
            .tracking(size * 0.26 / 44)
            .foregroundColor(tone.letters)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .dynamicTypeSize(...DynamicTypeSize.large) // the circle has a fixed size; its letters do too
            .frame(width: size, height: size)
            .background(Circle().fill(tone.background))
            .overlay(Circle().strokeBorder(TrampColor.text, lineWidth: highlighted ? 2 : 0))
            .accessibilityHidden(true)
    }
}
