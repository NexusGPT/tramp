import SwiftUI

/// A bank's 90-day access (drawing `.meter`): "Bank access · 5 days of 90 left" over 18 ticks, one tick
/// per five days, filled for the days left: green while live, amber when it ends soon.
struct AccessMeter: View {
    let daysLeft: Int
    let daysTotal: Int
    let state: ConnectionViewState

    static let ticks = 18

    /// Ticks filled: the days left in eighteenths, rounded (5 of 90 → 1, 87 of 90 → 17); at least one
    /// while any day is left, none once it has ended.
    static func filled(daysLeft: Int, daysTotal: Int) -> Int {
        guard daysLeft > 0, daysTotal > 0 else { return 0 }
        let share = Double(min(daysLeft, daysTotal)) / Double(daysTotal) * Double(ticks)
        return max(1, min(ticks, Int(share.rounded())))
    }

    var body: some View {
        let lit = Self.filled(daysLeft: daysLeft, daysTotal: daysTotal)
        VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(ConnectionsText.bankAccess).foregroundColor(TrampColor.muted)
                Spacer(minLength: 8)
                (Text(ConnectionsText.days(max(0, daysLeft))).foregroundColor(TrampColor.text).font(TrampFont.font(12, .medium, relativeTo: .subheadline))
                 + Text(" of \(daysTotal) left").foregroundColor(TrampColor.muted))
            }
            .font(TrampType.detail)
            HStack(spacing: 2.5) {
                ForEach(0..<Self.ticks, id: \.self) { i in
                    RoundedRectangle(cornerRadius: i < lit ? 4 : 3, style: .continuous)
                        .fill(i < lit ? fill : TrampColor.track)
                }
            }
            .frame(height: 10)
            .accessibilityHidden(true)
        }
        .accessibilityElement(children: .combine)
    }

    /// The drawn meter colours (#22C55E live, #E5A100 ending): no design-system token yet (reported).
    private var fill: Color {
        state == .endsSoon ? Color(trampHex: "E5A100") : Color(trampHex: "22C55E")
    }
}

/// Invoices a mailbox search found per week of the month (drawing `.wk`): one bar per week, heights in
/// proportion to the busiest week, the last week in full cyan.
struct WeekBars: View {
    let counts: [Int]
    static let tallest: CGFloat = 34

    static func height(_ count: Int, max top: Int) -> CGFloat {
        guard top > 0 else { return 4 }
        return Swift.max(4, tallest * CGFloat(count) / CGFloat(top))
    }

    var body: some View {
        let top = counts.max() ?? 0
        HStack(alignment: .bottom, spacing: 10) {
            ForEach(Array(counts.enumerated()), id: \.offset) { i, n in
                VStack(spacing: 4) {
                    Spacer(minLength: 0)
                    UnevenRoundedRectangle(topLeadingRadius: 5, bottomLeadingRadius: 2,
                                           bottomTrailingRadius: 2, topTrailingRadius: 5, style: .continuous)
                        .fill(i == counts.count - 1 ? TrampColor.cyanDeep : TrampColor.cyanDeep.opacity(0.55))
                        .frame(height: Self.height(n, max: top))
                        .frame(maxWidth: .infinity)
                        .padding(.horizontal, 12)
                    Text("W\(i + 1)").font(TrampFont.font(10, .regular, relativeTo: .caption2))
                        .foregroundColor(TrampColor.muted)
                }
                .frame(maxWidth: .infinity)
            }
        }
        .frame(height: 64)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(counts.enumerated().map { "Week \($0.offset + 1): \($0.element)" }.joined(separator: ", "))
    }
}
