import SwiftUI

/// "Chasing a missing document" (mockup `.rhythm`): the ask, each reminder and the hand-over as dots
/// on one line, then the rule in a sentence. Edit opens the chase panel for a finance lead only.
struct RulesChaseCard: View {
    let every: Int
    let handOver: Int
    let editable: Bool
    var edit: () -> Void = {}

    var body: some View {
        TrampCard(padding: 0) {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(RulesPeopleCopy.chaseHeading.uppercased()).font(TrampType.label)
                        .tracking(TrampType.labelTracking).foregroundColor(TrampColor.muted)
                        .accessibilityAddTraits(.isHeader)
                    Spacer()
                    if editable {
                        Button(RulesPeopleCopy.edit, action: edit)
                            .font(TrampFont.font(12, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
                            .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap, alignment: .trailing)
                            .accessibilityLabel("Edit chasing")
                            .accessibilityIdentifier(RulesID.chaseEdit)
                    }
                }
                .frame(minHeight: TrampMetrics.minTap)
                RulesChaseDays(dots: RulesPeopleRules.dots(every: every, handOver: handOver)).padding(.top, 4)
                Text(RulesPeopleCopy.chaseSentence(every: every, handOver: handOver))
                    .font(TrampFont.font(12.5, .regular, relativeTo: .subheadline)).foregroundColor(TrampColor.muted)
                    .lineSpacing(4).fixedSize(horizontal: false, vertical: true).padding(.top, 14)
            }
            .padding(.horizontal, 18).padding(.top, 8).padding(.bottom, 20)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(RulesID.chase)
    }
}

/// The dots on their line: cyan bell for the ask, amber refresh per reminder, red people for the hand-over.
struct RulesChaseDays: View {
    let dots: [RulesPeopleRules.Dot]

    var body: some View {
        HStack(alignment: .bottom, spacing: 0) {
            ForEach(Array(dots.enumerated()), id: \.offset) { i, dot in
                if i > 0 { Spacer(minLength: 0) }
                VStack(spacing: 6) {
                    TrampIcon(name: icon(dot), size: 12).foregroundColor(colors(dot).fg)
                        .frame(width: 24, height: 24)
                        .background(Circle().fill(colors(dot).bg))
                        .background(Circle().fill(TrampColor.card).padding(-3))
                    Text(label(dot)).font(TrampFont.font(10.5, .regular, relativeTo: .caption2))
                        .foregroundColor(TrampColor.muted).monospacedDigit().fixedSize()
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(spoken(dot))
                .accessibilityIdentifier(RulesID.chaseDay)
            }
        }
        .background(alignment: .top) {
            Rectangle().fill(TrampColor.separator).frame(height: 2).padding(.horizontal, 12).padding(.top, 26) // under the dots, as drawn (`.days:before`)
        }
    }

    private func icon(_ d: RulesPeopleRules.Dot) -> TrampIconName {
        switch d {
        case .ask: return .bell
        case .remind, .more: return .refresh
        case .handOver: return .users
        }
    }

    private func colors(_ d: RulesPeopleRules.Dot) -> (bg: Color, fg: Color) {
        switch d {
        case .ask: return (TrampColor.cyan, TrampColor.ink)
        case .remind, .more: return Self.tint(.waiting)
        case .handOver: return Self.tint(.late)
        }
    }

    /// The design system's state colours (StateTag), never a raw hex here.
    private static func tint(_ k: StateTag.Kind) -> (bg: Color, fg: Color) {
        guard let h = k.hex else { return (TrampColor.cardSecondary, TrampColor.muted) }
        return (.trampDynamic(light: h.0, dark: h.2), .trampDynamic(light: h.1, dark: h.3))
    }

    private func label(_ d: RulesPeopleRules.Dot) -> String {
        switch d {
        case .ask: return "Day 1"
        case .remind(let n), .handOver(let n): return "\(n)"
        case .more(let n): return "+\(n)"
        }
    }

    private func spoken(_ d: RulesPeopleRules.Dot) -> String {
        switch d {
        case .ask: return "Day 1, ask"
        case .remind(let n): return "Day \(n), reminder"
        case .more(let n): return "\(n) more reminders"
        case .handOver(let n): return "Day \(n), hand over to parent finance"
        }
    }
}
