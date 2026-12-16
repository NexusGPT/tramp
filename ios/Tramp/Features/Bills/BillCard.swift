import SwiftUI

/// One bill as a card of the two-column grid (drawing `.bk2`): the stage tile and the amount, the
/// supplier on up to three lines (all of it at the accessibility sizes), the stage line, the progress ticks, then the state word and the due
/// date. A bill waiting for this person's approval carries an orange ring.
struct BillCard: View {
    let row: BillRow
    let index: Int
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let (tileFill, tileInk, icon) = BillsPalette.tile(row, index: index)
        let foot = BillsText.footLine(row)
        let ring = row.needsYou && row.stage == .toApprove
        let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top) {
                    TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall)
                        .foregroundColor(tileInk)
                        .frame(width: 36, height: 36)
                        .background(RoundedRectangle(cornerRadius: 11, style: .continuous).fill(tileFill))
                    Spacer(minLength: 6)
                    BillAmountView(amount: row.shownAmount, font: TrampFont.font(16, .semibold, relativeTo: .body),
                                   baseSize: 16, minimumScale: 0.7)
                        .tracking(-0.32)
                }
                Text(row.supplier.name)
                    .font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 3).lineSpacing(1).multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 14)
                Text(BillsText.stageLine(row))
                    .font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                    .lineLimit(typeSize.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.85)
                    .padding(.top, 3)
                Spacer(minLength: 11)
                ProgressTicks(fraction: ProgressTicks.fraction(row), color: tileFill)
                HStack {
                    Text(foot.text).foregroundColor(foot.isWarning ? TrampColor.wait : TrampColor.muted)
                        .lineLimit(1).minimumScaleFactor(0.85)
                    Spacer(minLength: 4)
                    Text(BillsText.dueShort(row.dueOn)).foregroundColor(TrampColor.muted)
                        .lineLimit(1).minimumScaleFactor(0.85)
                }
                .font(TrampFont.font(11, .regular, relativeTo: .caption))
                .padding(.top, 8)
            }
            .padding(EdgeInsets(top: 16, leading: 14, bottom: 14, trailing: 14))
            .frame(maxWidth: .infinity, minHeight: 181, alignment: .topLeading)
            .background(shape.fill(TrampColor.card))
            .overlay(ring ? shape.strokeBorder(TrampColor.orange, lineWidth: 1.5) : nil)
            .contentShape(shape)
            .trampCardShadow()
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(BillsText.cardLabel(row))
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier(A11yID.Bills.row)
    }
}
