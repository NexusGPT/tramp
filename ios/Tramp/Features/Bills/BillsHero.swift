import SwiftUI

/// The frosted hero of Bills (drawing `.night.wal`): "Due this month · 4 bills" with the waiting tag,
/// the month's total, the money-by-stage bar and its legend, then the four round actions.
struct BillsHero: View {
    let list: ListBillsResponse
    let waitingApprovals: Int
    let filterTitle: String
    let filterOn: Bool
    let showsMailbox: Bool
    let onPhoto: () -> Void
    let onFile: () -> Void
    let onMailbox: () -> Void
    let onFilter: () -> Void

    var body: some View {
        GlassCard(cornerRadius: TrampMetrics.Radius.hero, padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center) { dueLine; Spacer(minLength: 8); waits }
                    VStack(alignment: .leading, spacing: 6) { dueLine; waits }
                }
                amount.padding(.top, 12)
                if list.dueThisMonth.total.cents > 0 {
                    StageBar(segments: segments).padding(.top, 16)
                    legend.padding(.top, 10)
                }
                actions.padding(.top, 20)
            }
            .padding(EdgeInsets(top: 20, leading: 20, bottom: 18, trailing: 20))
        }
    }

    private var dueLine: some View {
        Text(BillsText.dueLine(count: list.dueThisMonth.count))
            .font(TrampFont.font(12, .regular, relativeTo: .subheadline))
            .foregroundColor(TrampColor.muted)
            .fixedSize()
    }

    @ViewBuilder
    private var waits: some View {
        if let words = BillsText.waitsLine(waitingApprovals) {
            StateTag(text: words, kind: .cyan).accessibilityIdentifier(A11yID.Bills.waits)
        }
    }

    private var amount: some View {
        let parts = EuroParts(cents: list.dueThisMonth.total.cents)
        return (Text(parts.whole).foregroundColor(TrampColor.text)
            + Text(parts.cents).font(TrampFont.font(22.8, .medium, relativeTo: .largeTitle))
                .foregroundColor(TrampColor.muted))
            .font(TrampFont.font(38, .semibold, relativeTo: .largeTitle))
            .tracking(-1.33)
            .monospacedDigit()
            .lineLimit(1).minimumScaleFactor(0.4)
            // The drawing sets this figure with line-height 1: the box is as tall as the type.
            .frame(height: 38)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(parts.full)
            .accessibilityIdentifier(A11yID.Bills.total)
    }

    private var segments: [StageBar.Segment] {
        [.init(id: "check", cents: list.byStage.to_check.cents, color: BillsPalette.toCheck),
         .init(id: "approve", cents: list.byStage.to_approve.cents, color: BillsPalette.toApprove),
         .init(id: "pay", cents: list.byStage.to_pay.cents, color: BillsPalette.toPay),
         .init(id: "paid", cents: list.byStage.paid.cents, color: BillsPalette.paidBar)]
    }

    /// "To approve €1,633 · To pay €3,585 · Paid" as drawn; "To check" joins only when it holds money.
    private var legend: some View {
        let s = list.byStage
        var keys: [(String, Color)] = []
        if s.to_check.cents > 0 { keys.append((BillsText.legend("To check", cents: s.to_check.cents), BillsPalette.toCheck)) }
        keys.append((BillsText.legend("To approve", cents: s.to_approve.cents), BillsPalette.toApprove))
        keys.append((BillsText.legend("To pay", cents: s.to_pay.cents), BillsPalette.toPay))
        keys.append(("Paid", BillsPalette.paidDot))
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { ForEach(keys, id: \.0) { key($0.0, $0.1) } }
            VStack(alignment: .leading, spacing: 4) { ForEach(keys, id: \.0) { key($0.0, $0.1) } }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(A11yID.Bills.legend)
    }

    private func key(_ text: String, _ color: Color) -> some View {
        HStack(spacing: 5) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(text).font(TrampFont.font(11, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
                .lineLimit(1).fixedSize()
        }
    }

    private var actions: some View {
        HStack(spacing: 0) {
            RoundAction(title: BillsText.photo, icon: .camera, main: true, action: onPhoto)
                .accessibilityIdentifier(A11yID.Bills.addPhoto)
            RoundAction(title: BillsText.file, icon: .upload, action: onFile)
                .accessibilityIdentifier(A11yID.Bills.addFile)
            if showsMailbox {
                RoundAction(title: BillsText.mailbox, icon: .inbox, action: onMailbox)
                    .accessibilityIdentifier(A11yID.Bills.mailbox)
            }
            RoundAction(title: filterTitle, icon: .sliders, main: false, action: onFilter)
                .accessibilityIdentifier(A11yID.Bills.filter)
                .accessibilityValue(filterOn ? filterTitle : "All bills")
        }
    }
}
