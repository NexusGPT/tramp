import SwiftUI

/// The big figure at the top of a screen (To do: "WAITING ON YOU · 6 ITEMS", "€7,706.13", "2 late ·
/// oldest paid 17 Oct, 31 days ago"). The web look's `.big`: 32/600 tracked -0.02 em, the cents 19/500
/// in the muted grey, untracked (phone-web.js lines 30-31). Red only for the late count.
/// At every text size the whole amount stays visible: it shrinks before it would ever be cut.
struct HeroAmount<Accessory: View>: View {
    let label: String
    var emphasis: String?
    let cents: Int
    var lateText: String?
    var note: String?
    var amountIdentifier: String?
    @ViewBuilder var accessory: () -> Accessory

    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.s) {
            (Text(label.uppercased()).foregroundColor(TrampColor.muted)
                + Text(emphasis.map { " · " + $0.uppercased() } ?? "").foregroundColor(TrampColor.text))
                .font(TrampType.label)
                .tracking(TrampType.labelTracking)
            HStack(alignment: .center, spacing: 18) {
                amount
                accessory()
            }
            if lateText != nil || note != nil {
                (Text(lateText ?? "").font(TrampFont.font(12.3, .semibold, relativeTo: .subheadline))
                    .foregroundColor(TrampColor.late)
                    + Text(lateText != nil && note != nil ? " · " : "")
                    + Text(note ?? ""))
                    .font(TrampFont.font(12.3, .regular, relativeTo: .subheadline))
                    .foregroundColor(TrampColor.muted)
            }
        }
    }

    private var amount: some View {
        let parts = EuroParts(cents: cents)
        return (Text(parts.whole).font(TrampType.heroAmount).tracking(TrampType.heroTracking)
                .foregroundColor(TrampColor.text)
            + Text(parts.cents).font(TrampType.heroCents).tracking(0).foregroundColor(TrampColor.muted))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.4)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(parts.full)
            .accessibilityIdentifier(amountIdentifier ?? "")
    }
}

extension HeroAmount where Accessory == EmptyView {
    init(label: String, emphasis: String? = nil, cents: Int, lateText: String? = nil, note: String? = nil,
         amountIdentifier: String? = nil) {
        self.init(label: label, emphasis: emphasis, cents: cents, lateText: lateText, note: note,
                  amountIdentifier: amountIdentifier, accessory: { EmptyView() })
    }
}
