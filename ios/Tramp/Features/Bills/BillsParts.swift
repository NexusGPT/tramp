import SwiftUI

/// Identifiers of the Bills screen beyond the two in FeatureRegistry (`bills.screen`, `bills.row`).
/// Declared here, under this screen's prefix, for the contract owner to adopt.
extension A11yID.Bills {
    static let total = "bills.total"
    static let waits = "bills.waits"
    static let legend = "bills.legend"
    static let addPhoto = "bills.add.photo"
    static let addFile = "bills.add.file"
    static let mailbox = "bills.mailbox"
    static let filter = "bills.filter"
    static let search = "bills.search"
    static let searchField = "bills.searchField"
    static let empty = "bills.empty"
    static let error = "bills.error"
    static let retry = "bills.retry"
    static let adding = "bills.adding"
}

/// The stage colours of the drawing (#s8). Orange, cyan and violet are brand tokens; the paid green
/// (#34C77B) and the paid bar grey (#3A404A, dot #5E6672) are drawn values the design system has no
/// token for yet (reported to the lead, not added to the design system from here).
enum BillsPalette {
    static let toApprove = TrampColor.orange
    static let toPay = TrampColor.cyan
    static let toCheck = TrampColor.wait
    static let paidBar = Color(trampHex: "3A404A")
    static let paidDot = Color(trampHex: "5E6672")
    static let paidTile = Color(trampHex: "34C77B")
    static let rejected = TrampColor.late

    /// A card's tile: (fill, icon colour, icon). To-pay cards alternate cyan and violet as drawn.
    static func tile(_ row: BillRow, index: Int) -> (Color, Color, TrampIconName) {
        switch row.stage {
        case .toCheck: return (TrampColor.wait, .white, .scanLine)
        case .toApprove: return (TrampColor.orange, .white, .receipt)
        case .toPay: return !index.isMultiple(of: 2) ? (TrampColor.cyanDeep, TrampColor.ink, .landmark)
                                                     : (TrampColor.violet, .white, .landmark)
        case .paid: return (paidTile, .white, .circleCheck)
        case .rejected: return (TrampColor.late, .white, .x)
        }
    }
}

/// The money-by-stage bar (drawing `.sb`): one rounded segment per stage with money, widths in
/// proportion to the amounts, 9 points high, 4 apart.
struct StageBar: View {
    struct Segment: Identifiable {
        let id: String
        let cents: Int
        let color: Color
    }

    let segments: [Segment]

    var body: some View {
        let shown = segments.filter { $0.cents > 0 }
        let sum = max(1, shown.reduce(0) { $0 + $1.cents })
        GeometryReader { geo in
            let room = geo.size.width - CGFloat(max(0, shown.count - 1)) * 4
            HStack(spacing: 4) {
                ForEach(shown) { s in
                    Capsule().fill(s.color)
                        .frame(width: max(9, room * CGFloat(s.cents) / CGFloat(sum)))
                }
            }
        }
        .frame(height: 9)
        .accessibilityHidden(true)
    }
}

/// A round action under the hero (drawing `.rounds`): a 50-point disc with its icon, the label below.
/// The main one is cyan; the others are frosted white (light) or graphite (dark).
struct RoundAction: View {
    let title: String
    let icon: TrampIconName
    var main = false
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Button(action: action) {
            VStack(spacing: 9) {
                TrampIcon(name: icon, size: 18)
                    .foregroundColor(main ? TrampColor.ink : TrampColor.text)
                    .frame(width: 50, height: 50)
                    .background(Circle().fill(disc))
                    .shadow(color: main ? TrampColor.cyan.opacity(scheme == .dark ? 0.45 : 0.3) : .clear, radius: 11)
                Text(title).font(TrampFont.font(11.5, .regular, relativeTo: .caption))
                    .foregroundColor(TrampColor.muted)
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
            .frame(maxWidth: .infinity, minHeight: TrampMetrics.minTap)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityLabel(title)
    }

    private var disc: Color {
        if main { return TrampColor.cyan }
        return scheme == .dark ? Color(trampHex: "20252D") : Color.white.opacity(0.72)
    }
}

/// A card's progress (drawing `.ticks2`): a filled bar for the way done, small ticks for the way left.
struct ProgressTicks: View {
    let fraction: CGFloat
    let color: Color

    var body: some View {
        GeometryReader { geo in
            let filled = geo.size.width * min(1, max(0, fraction))
            let rest = geo.size.width - filled
            let count = rest < 6 ? 0 : max(1, Int((rest - 2.5) / 11.5))
            HStack(spacing: 2.5) {
                RoundedRectangle(cornerRadius: 4).fill(color).frame(width: filled)
                ForEach(0..<count, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 3).fill(TrampColor.track)
                }
            }
        }
        .frame(height: 12)
        .accessibilityHidden(true)
    }

    /// How far along the bill is: to check 0.2, approval 0.25 to 0.75 by step, to pay 0.86, paid 1.
    static func fraction(_ row: BillRow) -> CGFloat {
        switch row.stage {
        case .toCheck: return 0.2
        case .toApprove:
            // A draft gives no step count: the bar shows the approval just begun.
            guard let steps = row.stepsTotal else { return 0.25 }
            let total = CGFloat(max(1, steps)), step = CGFloat(row.step ?? 1)
            return 0.25 + 0.5 * min(1, step / total)
        case .toPay: return 0.86
        case .paid: return 1
        case .rejected: return 0
        }
    }
}
