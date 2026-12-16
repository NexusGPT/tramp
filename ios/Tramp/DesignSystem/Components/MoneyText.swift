import SwiftUI

/// The display of an amount, docs/CONTRACT.md "## Money": euro sign first, comma thousands, dot cents
/// (`formatEuro` → "€7,706.13"). Integer cents in, never a float. The whole part and the cents are split
/// so the cents can be dimmed; the accessibility label always carries the whole amount in one string.
struct EuroParts: Equatable {
    let whole: String   // "€7,706"
    let cents: String   // ".13"
    var full: String { whole + cents }

    init(cents total: Int) {
        let value = abs(total)
        let units = value / 100, rest = value % 100
        var digits = String(units)
        var grouped = ""
        while digits.count > 3 {
            grouped = "," + digits.suffix(3) + grouped
            digits.removeLast(3)
        }
        whole = "€" + digits + grouped
        cents = "." + (rest < 10 ? "0" : "") + String(rest)
    }
}

/// An amount with dimmed, smaller cents (.c in the screens: muted, 0.6 to 0.7 of the size, weight 500).
struct MoneyText: View {
    let cents: Int
    var font: Font = TrampType.rowAmount
    var color: Color = TrampColor.text
    /// Size of the cents relative to the whole part.
    var centsScale: CGFloat = 0.7
    var baseSize: CGFloat = 14
    /// How far the amount may shrink to fit (1 = never). Rows move the amount under the title instead.
    var minimumScale: CGFloat = 1

    var body: some View {
        let parts = EuroParts(cents: cents)
        (Text(parts.whole).font(font).foregroundColor(color)
            + Text(parts.cents)
                .font(TrampFont.font(baseSize * centsScale, .medium, relativeTo: .body))
                .foregroundColor(TrampColor.muted))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(minimumScale)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(parts.full)
    }
}
