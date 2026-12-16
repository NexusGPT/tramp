import SwiftUI

/// A bill's amount as `BillAmount` says: the euro amount with dimmed cents, a foreign bill's own amount in
/// small light type beside it, or the plain words of a missing one. Never €0.00 for an amount not read.
struct BillAmountView: View {
    let amount: BillAmount
    var font: Font = TrampType.rowAmount
    var baseSize: CGFloat = 14
    var centsScale: CGFloat = 0.7
    var minimumScale: CGFloat = 1
    var alignment: HorizontalAlignment = .trailing
    /// The size of the small line (own amount, "no euro rate yet") and of "Amount not read yet".
    var noteSize: CGFloat = 11

    var body: some View {
        VStack(alignment: alignment, spacing: 2) {
            switch amount {
            case .euros(let cents), .converted(let cents, _):
                MoneyText(cents: cents, font: font, centsScale: centsScale, baseSize: baseSize, minimumScale: minimumScale)
            case .noRate(let own):
                Text(own.text).font(font).foregroundColor(TrampColor.text).monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(minimumScale)
            case .notRead:
                small(BillMissing.amount)
            }
            if let note = amount.note { small(note) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(amount.label)
    }

    private func small(_ text: String) -> some View {
        Text(text).font(TrampFont.font(noteSize, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
            .monospacedDigit()
            .multilineTextAlignment(alignment == .trailing ? .trailing : (alignment == .center ? .center : .leading))
            .lineLimit(2).minimumScaleFactor(0.85)
            .fixedSize(horizontal: false, vertical: true)
    }
}
