import SwiftUI

/// One payment of the list (mockup `.mr`): the date badge, the supplier on up to two lines with its detail
/// line, and on the right the amount over its state tag. A tap opens the payment and its document.
/// At accessibility text sizes the amount and tag move under the supplier, so nothing is cut.
struct MatchedRow: View {
    let row: MovementRow
    let today: String
    var open: () -> Void = {}
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let text = MatchedRules.text(for: row, today: today)
        Button(action: open) {
            HStack(alignment: typeSize.isAccessibilitySize ? .top : .center, spacing: TrampMetrics.Space.m) {
                MatchedDateBadge(date: row.date, tone: text.tone)
                if typeSize.isAccessibilitySize {
                    VStack(alignment: .leading, spacing: 6) { titles(text); trailing(text, alignment: .leading) }
                } else {
                    titles(text)
                    trailing(text, alignment: .trailing)
                }
            }
            .padding(.horizontal, 14).padding(.vertical, TrampMetrics.Space.m)
            .frame(maxWidth: .infinity, minHeight: TrampMetrics.minTap, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card))
            .trampCardShadow()
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label(text))
        .accessibilityHint("Opens the payment and its document")
        .accessibilityIdentifier(MatchedID.row)
    }

    private func titles(_ text: MatchedRowText) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            // Three lines before any cut: a 40-character supplier beside a 7-digit amount stays whole.
            Text(row.counterparty)
                .font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 3)
                .fixedSize(horizontal: false, vertical: true)
            Text(text.detail)
                .font(TrampType.detail).foregroundColor(TrampColor.muted)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func trailing(_ text: MatchedRowText, alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 4) {
            MoneyText(cents: row.amount.cents, font: TrampFont.font(15, .semibold, relativeTo: .body),
                      centsScale: 0.7, baseSize: 15)
            StateTag(text: text.tag, kind: tagKind(text.tone, state: row.state))
        }
        .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
        .layoutPriority(1)
    }

    private func tagKind(_ tone: MatchedTone, state: MovementState) -> StateTag.Kind {
        switch tone {
        case .late: return .late
        case .waiting: return .waiting
        case .plain: return state == .moneyIn ? .neutral : .ok
        }
    }

    private func label(_ text: MatchedRowText) -> String {
        let date = MatchedDates.weekday(row.date) + " " + MatchedDates.dayMonth(row.date)
        return [date, row.counterparty, text.detail, EuroParts(cents: row.amount.cents).full, text.tag]
            .joined(separator: ", ")
    }
}

/// The day of a payment in a small rounded block (mockup `.db`): plain when matched, amber while
/// waiting, red when late. The tone reuses the state tag's colours, so the two always agree.
struct MatchedDateBadge: View {
    let date: String
    let tone: MatchedTone

    var body: some View {
        VStack(spacing: 1) {
            Text(MatchedDates.dayNumber(date))
                .font(TrampFont.font(17, .semibold, relativeTo: .headline)).monospacedDigit()
                .foregroundColor(ink)
            Text(MatchedDates.weekday(date).uppercased())
                .font(TrampFont.font(10, .medium, relativeTo: .caption2)).tracking(0.6)
                .foregroundColor(tone == .plain ? TrampColor.muted : ink.opacity(0.85))
        }
        .lineLimit(1)
        .padding(.vertical, 5).padding(.horizontal, 4)
        .frame(minWidth: 42)
        // The badge is decorative (the row's label carries the date); it grows only a little with the text.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(fill))
        .accessibilityHidden(true)
    }

    private var kind: StateTag.Kind? {
        switch tone {
        case .plain: return nil
        case .waiting: return .waiting
        case .late: return .late
        }
    }

    private var ink: Color {
        guard let h = kind?.hex else { return TrampColor.text }
        return .trampDynamic(light: h.1, dark: h.3)
    }

    private var fill: Color {
        guard let h = kind?.hex else { return TrampColor.cardSecondary }
        return .trampDynamic(light: h.0, dark: h.2)
    }
}
