import SwiftUI

/// The bar: back, the title, more (mockup `.top3`, 40-point round buttons on a 44-point tap area).
struct PaidTwiceBar: View {
    var payments: [DuplicateViewPaymentsItem] = []
    var onBack: () -> Void = {}
    var onOpenPayment: (String) -> Void = { _ in }

    var body: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: PaidTwiceCopy.back, diameter: 40, action: onBack)
                .accessibilityIdentifier(PaidTwiceID.back)
            Spacer()
            Text(PaidTwiceCopy.title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Menu {
                ForEach(payments, id: \.movementId) { p in
                    let d = PaidTwiceCopy.dayAndMonth(p.date)
                    Button("Open the payment of \(d.day) \(d.month)") { onOpenPayment(p.movementId) }
                }
            } label: {
                TrampIcon(name: .ellipsis).foregroundColor(TrampColor.text)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(TrampColor.pill)).trampCardShadow()
                    .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap)
            }
            .opacity(payments.isEmpty ? 0 : 1) // nothing to open: no control, the title stays centred
            .allowsHitTesting(!payments.isEmpty)
            .accessibilityHidden(payments.isEmpty)
            .accessibilityLabel(PaidTwiceCopy.more)
            .accessibilityIdentifier(PaidTwiceID.more)
        }
        .padding(.top, 11) // 13 drawn, less the 2 points the 44 tap area adds around a 40 circle
    }
}

/// The glass card: supplier, how many times and how far apart, the amount and "× 2" (`.dcard .hc`).
struct PaidTwiceSummary: View {
    let pair: DuplicateView
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let ax = typeSize.isAccessibilitySize
        let layout = ax ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        GlassCard(padding: TrampMetrics.Space.l) {
            layout {
                Orb(initials: Orb.initials(of: pair.supplier.name), tone: .red, size: TrampMetrics.Size.orbSmall)
                VStack(alignment: .leading, spacing: 2) {
                    Text(pair.supplier.name).font(TrampType.rowTitle).foregroundColor(TrampColor.text).lineLimit(ax ? nil : 2)
                    Text(PaidTwiceCopy.subtitle(timesPaid: pair.timesPaid, daysApart: pair.daysApart))
                        .font(TrampType.rowDetail).foregroundColor(TrampColor.muted).lineLimit(ax ? nil : 1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                VStack(alignment: ax ? .leading : .trailing, spacing: 2) {
                    MoneyText(cents: pair.amount.cents, font: TrampFont.font(18, .semibold, relativeTo: .title3),
                              centsScale: 0.6, baseSize: 18)
                    Text(PaidTwiceCopy.timesMark(pair.timesPaid)).font(TrampFont.font(11, .regular, relativeTo: .caption2))
                        .foregroundColor(PaidTwiceTint.late)
                }
                .fixedSize()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(pair.supplier.name), \(PaidTwiceCopy.subtitle(timesPaid: pair.timesPaid, daysApart: pair.daysApart)), \(EuroParts(cents: pair.amount.cents).full) each time")
        .accessibilityIdentifier(PaidTwiceID.summary)
    }
}

/// The colours this screen takes from the design system's state table (StateTag), never a raw hex.
enum PaidTwiceTint {
    private static func fg(_ k: StateTag.Kind) -> Color { k.hex.map { .trampDynamic(light: $0.1, dark: $0.3) } ?? TrampColor.text }
    private static func bg(_ k: StateTag.Kind) -> Color { k.hex.map { .trampDynamic(light: $0.0, dark: $0.2) } ?? TrampColor.card }
    static var late: Color { fg(.late) }
    static var ok: Color { fg(.ok) }
    static var okBackground: Color { bg(.ok) }
    static let refundBackground = TrampColor.cyan.opacity(0.16)
}

/// "If it is a double payment, ask for €1,881.01 back" on a light cyan band (mockup `.after`).
struct PaidTwiceRefundLine: View {
    let cents: Int

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack { lead; Spacer(minLength: TrampMetrics.Space.s); amount }
            VStack(alignment: .leading, spacing: 2) { lead; amount }
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, TrampMetrics.Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(PaidTwiceTint.refundBackground))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(PaidTwiceCopy.refundLead) \(PaidTwiceCopy.refundAmount(cents))")
        .accessibilityIdentifier(PaidTwiceID.refund)
    }

    private var lead: some View {
        Text(PaidTwiceCopy.refundLead).font(TrampFont.font(13, .regular, relativeTo: .subheadline)).foregroundColor(TrampColor.text)
    }

    private var amount: some View {
        Text(PaidTwiceCopy.refundAmount(cents)).font(TrampFont.font(13, .semibold, relativeTo: .subheadline))
            .foregroundColor(TrampColor.text).monospacedDigit().lineLimit(1)
    }
}
