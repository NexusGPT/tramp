import SwiftUI

/// The top card of the Bill screen (mockup `.dcard`): supplier, number and due date, the amount and the
/// stage, then the bill drawn as a sheet with a stamp per warning the service raised.
struct BillHero: View {
    let bill: BillDetail

    var body: some View {
        GlassCard {
            VStack(spacing: 0) {
                header
                BillInvoiceSheet(bill: bill)
            }
        }
    }

    @Environment(\.dynamicTypeSize) private var typeSize

    /// At accessibility text sizes the amount and stage move under the name, so no word is ever broken.
    @ViewBuilder private var header: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.s) {
                HStack(alignment: .top, spacing: TrampMetrics.Space.m) { orb; title }
                amountAndStage(alignment: .leading)
            }
        } else {
            HStack(alignment: .top, spacing: TrampMetrics.Space.m) {
                orb
                title
                amountAndStage(alignment: .trailing).fixedSize()
            }
        }
    }

    private var orb: some View {
        Orb(initials: Orb.initials(of: bill.supplier.name), tone: .forName(bill.supplier.name),
            size: TrampMetrics.Size.orbSmall)
    }

    private var title: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(bill.supplier.name)
                .font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                .lineLimit(3).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(A11yID.Bill.supplier)
            Text(BillText.subtitle(bill))
                .font(TrampType.detail).foregroundColor(TrampColor.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func amountAndStage(alignment: HorizontalAlignment) -> some View {
        let stage = BillText.stage(bill)
        return VStack(alignment: alignment, spacing: 4) {
            BillAmountView(amount: bill.shownAmount, font: TrampFont.font(17, .semibold, relativeTo: .headline),
                           baseSize: 17, alignment: alignment, noteSize: 12)
                .accessibilityIdentifier(A11yID.Bill.amount)
            Text(stage.text)
                .font(TrampType.caption)
                .foregroundColor(Self.color(stage.tone))
                .accessibilityIdentifier(A11yID.Bill.stage)
        }
    }

    static func color(_ tone: BillText.Tone) -> Color {
        switch tone {
        case .waiting: return .trampDynamic(light: "9A5B00", dark: "FFC247")
        case .ok: return .trampDynamic(light: "11804A", dark: "4ADE80")
        case .late: return .trampDynamic(light: "D63447", dark: "FF6B6B")
        case .neutral: return TrampColor.muted
        }
    }
}

/// The bill as a tilted paper sheet (mockup `.inv .sh`): the supplier's mark and name, text lines, the
/// due date and the total. Paper stays white in both themes. Each warning is a red stamp across it.
struct BillInvoiceSheet: View {
    let bill: BillDetail
    @Environment(\.colorScheme) private var scheme

    private static let ink = Color(trampHex: "10131A")
    private static let line = Color(trampHex: "E3E7ED")
    private static let stampRed = Color(trampHex: "E5484D")

    var body: some View {
        ZStack(alignment: .topTrailing) {
            sheet
                .frame(width: 230, height: 268)
                // The drawing tilts the sheet back 14° (CSS perspective 900): a top-anchored squash of
                // the same visible height reads the same and keeps the gap under the header as drawn.
                .scaleEffect(x: 1, y: 0.9, anchor: .top)
                .rotationEffect(.degrees(-4))
                .shadow(color: .black.opacity(scheme == .dark ? 0.7 : 0.28), radius: 30, y: 30)
                .frame(maxWidth: .infinity)
                .padding(.top, 14)
            VStack(alignment: .trailing, spacing: 12) {
                ForEach(bill.warnings, id: \.self) { stamp($0) }
            }
            .padding(.top, 118)
            .padding(.trailing, 4)
        }
        .frame(height: 285)
        .accessibilityElement(children: .contain)
    }

    private var sheet: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color(trampHex: "34C77B"))
                    .frame(width: 26, height: 26)
                Text(bill.supplier.name).font(TrampFont.font(11, .semibold, relativeTo: .caption2))
                    .lineLimit(2)
            }
            bar(0.60).padding(.top, 14)
            bar(0.42)
            bar(0.76).padding(.top, 18)
            bar(0.68)
            bar(0.50)
            Spacer(minLength: 0)
            Rectangle().stroke(style: StrokeStyle(lineWidth: 1, dash: [3, 3])).frame(height: 1)
                .foregroundColor(Color(trampHex: "D9DEE5"))
            HStack(alignment: .firstTextBaseline) {
                Text(BillText.paperDue(bill)).font(TrampFont.font(12, .regular, relativeTo: .caption))
                Spacer(minLength: 6)
                // The figure drawn on the paper: the euro amount, a foreign bill's own amount with no rate,
                // or the missing words in the small type of the due date.
                let amount = bill.shownAmount
                Text(amount.mainText)
                    .font(amount == .notRead ? TrampFont.font(12, .regular, relativeTo: .caption)
                                             : TrampFont.font(17, .semibold, relativeTo: .headline))
                    .monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
            .padding(.top, 12)
        }
        .dynamicTypeSize(...DynamicTypeSize.large) // a drawing of paper: its size is fixed
        .foregroundColor(Self.ink)
        .padding(.horizontal, 18)
        .padding(.vertical, 20)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.white))
        .accessibilityHidden(true)
    }

    private func bar(_ fraction: CGFloat) -> some View {
        Capsule().fill(Self.line).frame(width: 194 * fraction, height: 5).padding(.top, 9)
    }

    private func stamp(_ warning: BillWarning) -> some View {
        Text(BillText.stampText(warning).uppercased())
            .font(TrampFont.font(11, .semibold, relativeTo: .caption2))
            .tracking(0.88)
            .foregroundColor(Self.stampRed)
            .padding(.horizontal, 10).padding(.vertical, 6)
            .background(RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(scheme == .dark ? Color(trampHex: "13171DD9") : Color.white.opacity(0.85)))
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Self.stampRed, lineWidth: 2.5))
            .shadow(color: Self.stampRed.opacity(0.25), radius: 8, y: 6)
            .fixedSize()
            .dynamicTypeSize(...DynamicTypeSize.xLarge) // drawn on the paper: it never wraps
            .rotationEffect(.degrees(-14))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(BillText.stampText(warning))
            .accessibilityIdentifier(warning == .newBankAccount ? A11yID.Bill.warningNewBankAccount
                                                                : "bill.warning.repeatedBill")
    }
}
