import SwiftUI

/// The two verdicts, side by side in equal halves as drawn (`.row-b` 1fr 1fr), stacked at accessibility
/// text sizes. Both wait while one call is in flight.
struct PaidTwiceDecision: View {
    let deciding: DecideDuplicateBodyVerdict?
    let decide: (DecideDuplicateBodyVerdict) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        layout {
            TrampButton(title: deciding == .doublePayment ? PaidTwiceCopy.working : PaidTwiceCopy.doublePayment,
                        kind: .primary) { decide(.doublePayment) }
                .opacity(deciding == .twoPurchases ? 0.45 : 1)
                .accessibilityLabel(PaidTwiceCopy.doublePayment)
                .accessibilityIdentifier(PaidTwiceID.doublePayment)
            TrampButton(title: deciding == .twoPurchases ? PaidTwiceCopy.working : PaidTwiceCopy.twoPurchases,
                        kind: .secondary) { decide(.twoPurchases) }
                .opacity(deciding == .doublePayment ? 0.45 : 1)
                .accessibilityLabel(PaidTwiceCopy.twoPurchases)
                .accessibilityIdentifier(PaidTwiceID.twoPurchases)
        }
        .disabled(deciding != nil)
    }
}

/// A line that says what happened or what went wrong, with its icon so colour never carries it alone.
struct PaidTwiceNotice: View {
    enum Kind { case done, problem }
    let text: String
    let kind: Kind

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: TrampMetrics.Space.s) {
            TrampIcon(name: kind == .done ? .circleCheck : .circleAlert, size: 14)
                .foregroundColor(kind == .done ? PaidTwiceTint.ok : PaidTwiceTint.late)
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
            Text(text).font(TrampType.detail).foregroundColor(TrampColor.text).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(kind == .done ? PaidTwiceID.result : PaidTwiceID.error)
    }
}

/// No pair left: a quiet card that says so (and, after a decision, what was recorded above it).
struct PaidTwiceEmpty: View {
    var body: some View {
        GlassCard {
            HStack(spacing: TrampMetrics.Space.m) {
                TrampIcon(name: .circleCheck).foregroundColor(PaidTwiceTint.ok)
                    .frame(width: 36, height: 36).background(Circle().fill(PaidTwiceTint.okBackground))
                VStack(alignment: .leading, spacing: 2) {
                    Text(PaidTwiceCopy.emptyTitle).font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                    Text(PaidTwiceCopy.emptyBody).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(PaidTwiceID.empty)
    }
}

/// The list did not load: the contract's words and Try again.
struct PaidTwiceFailed: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: TrampMetrics.Space.l) {
            PaidTwiceNotice(text: text, kind: .problem)
            TrampButton(title: PaidTwiceCopy.retry, icon: .refresh, kind: .secondary, action: retry)
                .accessibilityIdentifier(PaidTwiceID.retry)
        }
    }
}

/// First paint while the list loads: the drawn layout, greyed, so the screen keeps its shape.
struct PaidTwiceLoading: View {
    static let placeholder = DuplicateView(
        id: "dup_loading", entity: EntityRef(id: "ent_loading", name: "Centre"),
        supplier: SupplierRef(name: "Supplier name"), amount: Money(cents: 100_000), timesPaid: 2, daysApart: 2,
        payments: [
            DuplicateViewPaymentsItem(movementId: "mv_loading1", date: "2026-11-01", time: "09:00", accountLabel: "Account",
                                      documentLabel: "Invoice", matched: true),
            DuplicateViewPaymentsItem(movementId: "mv_loading2", date: "2026-11-03", time: "09:00", accountLabel: "Account",
                                      documentLabel: nil, matched: false),
        ],
        sharedFields: [.supplier, .amount, .reference], verdict: nil, refundToAsk: false)

    var body: some View {
        VStack(spacing: 0) {
            PaidTwiceSummary(pair: Self.placeholder)
            PaidTwicePayments(pair: Self.placeholder).padding(.top, TrampMetrics.Space.l)
        }
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
        .accessibilityIdentifier(PaidTwiceID.loading)
    }
}
