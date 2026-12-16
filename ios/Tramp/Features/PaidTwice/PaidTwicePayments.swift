import SwiftUI

/// The payments of the pair, one row each (mockup `.tw2`): date, time and account, what was found,
/// the amount and its state.
struct PaidTwicePayments: View {
    let pair: DuplicateView

    var body: some View {
        let firstHasDocument = pair.payments.first?.documentLabel != nil
        TrampCard(cornerRadius: 24, padding: 0) {
            VStack(spacing: 0) {
                ForEach(Array(pair.payments.enumerated()), id: \.element.movementId) { index, p in
                    PaidTwiceRow(payment: p, cents: pair.amount.cents, index: index, firstHasDocument: firstHasDocument)
                        .overlay(alignment: .top) {
                            if index > 0 { Rectangle().fill(TrampColor.separator).frame(height: 1) }
                        }
                }
            }
            .padding(.horizontal, TrampMetrics.Space.l)
            .padding(.vertical, 6)
        }
    }
}

private struct PaidTwiceRow: View {
    let payment: DuplicateViewPaymentsItem
    let cents: Int
    let index: Int
    let firstHasDocument: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let ax = typeSize.isAccessibilitySize
        let date = PaidTwiceCopy.dayAndMonth(payment.date)
        let detail = PaidTwiceCopy.rowDetail(payment, index: index, firstHasDocument: firstHasDocument)
        let tag = PaidTwiceCopy.rowTag(payment, index: index)
        let layout = ax ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(spacing: TrampMetrics.Space.m))
        layout {
            if ax {
                Text("\(date.day) \(date.month)").font(TrampType.rowTitle).foregroundColor(TrampColor.muted)
            } else {
                dateColumn(date)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(PaidTwiceCopy.rowTitle(payment)).font(TrampType.rowTitle).foregroundColor(TrampColor.text).lineLimit(ax ? nil : 2)
                Text(detail).font(TrampType.detail).foregroundColor(TrampColor.muted).lineLimit(ax ? nil : 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            VStack(alignment: ax ? .leading : .trailing, spacing: 2) {
                Text(EuroParts(cents: cents).full).font(TrampFont.font(16, .semibold, relativeTo: .body))
                    .foregroundColor(TrampColor.text).monospacedDigit().lineLimit(1)
                StateTag(text: tag, kind: payment.matched ? .ok : (index > 0 ? .late : .waiting))
            }
            .fixedSize()
        }
        .padding(.vertical, 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(date.day) \(date.month), \(PaidTwiceCopy.rowTitle(payment)), \(detail), \(EuroParts(cents: cents).full), \(tag)")
        .accessibilityIdentifier(PaidTwiceID.payment)
    }

    private func dateColumn(_ date: (day: String, month: String)) -> some View {
        VStack(spacing: 0) {
            Text(date.day).font(TrampFont.font(18, .semibold, relativeTo: .title3)).foregroundColor(TrampColor.text)
            Text(date.month).font(TrampFont.font(11, .regular, relativeTo: .caption2)).foregroundColor(TrampColor.muted)
        }
        .frame(width: 46)
    }
}
