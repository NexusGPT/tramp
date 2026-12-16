import SwiftUI

/// The glass card (mockup `.night.dcard`): the payment on top (supplier, paid line, amount, how many
/// details differ), then the document as read.
struct ComparePaymentCard: View {
    let sheet: CompareSheet
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the amount moves under the name, as ItemRow does.
        let row = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 10))
        GlassCard(padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: 0) {
                row {
                    Orb(initials: Orb.initials(of: sheet.supplier), tone: .forName(sheet.supplier),
                        size: TrampMetrics.Size.orbSmall)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(sheet.supplier).font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                            .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                        Text(sheet.paidLine).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                            .lineLimit(typeSize.isAccessibilitySize ? 3 : 1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: typeSize.isAccessibilitySize ? .leading : .trailing, spacing: 2) {
                        MoneyText(cents: sheet.amountCents, font: TrampFont.font(18, .semibold, relativeTo: .title3),
                                  centsScale: 0.6, baseSize: 18)
                        Text(sheet.summary).font(TrampFont.font(11, .regular, relativeTo: .caption))
                            .foregroundColor(sheet.differing.isEmpty ? TrampColor.ok : CompareTone.differs)
                            .lineLimit(1)
                            .accessibilityIdentifier(CompareID.summary)
                    }
                    .fixedSize()
                }
                .accessibilityElement(children: .combine)
                ComparePaper(sheet: sheet).padding(.top, 20).padding(.horizontal, 2)
            }
        }
    }
}

/// The differing details under the card (mockup `.diff`): the pin number of the paper, the detail, the
/// document's value struck through and the payment's value. Built on the design system's DetailCheckRow.
struct CompareDiffList: View {
    let sheet: CompareSheet

    var body: some View {
        if !sheet.differing.isEmpty {
            TrampCard(padding: 0) {
                VStack(spacing: 0) {
                    ForEach(Array(sheet.differing.enumerated()), id: \.element.id) { index, detail in
                        HStack(spacing: TrampMetrics.Space.m) {
                            Text("\(detail.pin)").font(TrampFont.font(10, .semibold, relativeTo: .caption2))
                                .dynamicTypeSize(...DynamicTypeSize.large)
                                .foregroundColor(.white)
                                .frame(width: 22, height: 22).background(Circle().fill(PaperInk.differs))
                                .accessibilityHidden(true)
                            DetailCheckRow(label: detail.label, value: detail.onPayment,
                                           verdict: .differ(read: detail.onDocument),
                                           showsSeparator: index < sheet.differing.count - 1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier(CompareID.diff(detail.kind))
                    }
                }
                .padding(.vertical, 4).padding(.horizontal, TrampMetrics.Space.l)
            }
        }
    }
}

/// The top bar (mockup `.top3`): back, the title, close.
struct CompareTopBar: View {
    var back: () -> Void
    var close: () -> Void

    var body: some View {
        HStack {
            RoundIconButton(icon: .chevronLeft, label: "Back", diameter: 40, action: back)
                .accessibilityIdentifier(CompareID.back)
            Spacer()
            Text(CompareText.title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            RoundIconButton(icon: .x, label: "Close", diameter: 40, action: close)
                .accessibilityIdentifier(CompareID.close)
        }
    }
}

/// The amber of "2 details differ" (mockup `.lt.a`: #9A5B00 light, #FFC247 dark).
enum CompareTone {
    static let differs = Color.trampDynamic(light: "9A5B00", dark: "FFC247")
}
