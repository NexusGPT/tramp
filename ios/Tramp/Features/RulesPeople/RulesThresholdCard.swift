import SwiftUI

/// "Second approval from": the threshold slider and who approves under and over it (mockup `.rs`).
/// A finance lead drags the knob and the value is saved when the finger lifts; anyone else sees the
/// same card without a knob to drag.
struct RulesThresholdCard: View {
    let rules: GetRulesResponse
    let people: [PersonView]
    let meId: String?
    let editable: Bool
    var save: (Int) -> Void = { _ in }

    private var cents: Int { rules.approvalThreshold.cents }

    var body: some View {
        TrampCard(cornerRadius: 24, padding: 18) {
            VStack(alignment: .leading, spacing: 0) {
                Text(RulesPeopleCopy.thresholdHeading).font(TrampFont.font(15, .medium, relativeTo: .headline))
                    .foregroundColor(TrampColor.text).accessibilityAddTraits(.isHeader)
                Text(rules.loneMode ? RulesPeopleCopy.loneLead : RulesPeopleCopy.thresholdLead)
                    .font(TrampFont.font(12.5, .regular, relativeTo: .subheadline)).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, 2)
                RulesThresholdSlider(cents: cents, editable: editable, save: save).padding(.top, 14)
                VStack(spacing: 0) { rows }.padding(.top, 14)
            }
        }
        .accessibilityIdentifier(RulesID.threshold)
    }

    @ViewBuilder private var rows: some View {
        let id = rules.entityId
        let first = RulesPeopleRules.firstStep(of: id, in: people)
        let second = RulesPeopleRules.secondStep(of: id, in: people)
        if rules.loneMode {
            let alone = first.first ?? second.first
            RulesApprovalRow(title: RulesPeopleCopy.everyBill,
                             detail: alone.map { $0.id == meId ? RulesPeopleCopy.youAlone : RulesPeopleCopy.aloneOther($0.name) }
                                ?? RulesPeopleCopy.youAlone,
                             avatars: alone.map { [$0] } ?? [])
        } else {
            RulesApprovalRow(title: RulesPeopleCopy.under(cents), detail: RulesPeopleCopy.oneApproval, avatars: first)
            Divider().overlay(TrampColor.separator)
            RulesApprovalRow(title: RulesPeopleCopy.andMore(cents),
                             detail: RulesPeopleRules.hasSecondApprover(first, second)
                                ? RulesPeopleCopy.steps(first, second) : RulesPeopleCopy.needsSecondLead,
                             avatars: first + second.filter { s in !first.contains { $0.id == s.id } },
                             warn: !RulesPeopleRules.hasSecondApprover(first, second))
        }
    }
}

/// One line of who approves (mockup `.rl`): the amount, the people, their initials.
struct RulesApprovalRow: View {
    let title: String
    let detail: String
    let avatars: [PersonView]
    var warn = false

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(TrampType.body).foregroundColor(TrampColor.text)
                Text(detail).font(TrampType.detail).foregroundColor(warn ? TrampColor.late : TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: 6) {
                ForEach(avatars.prefix(4), id: \.id) { p in
                    Orb(initials: p.initials, tone: RulesTone.of(p), size: 30)
                }
            }
        }
        .padding(.vertical, 12)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title), \(detail)")
        .accessibilityIdentifier(RulesID.approvalRow)
    }
}

/// The tint of a person's initials, by role, as drawn: member cyan, finance lead violet, accountant orange.
enum RulesTone {
    static func of(_ p: PersonView) -> Orb.Tone {
        switch RulesPeopleRules.role(p) {
        case .member: return .cyan
        case .financeLead: return .violet
        case .accountant: return .orange
        }
    }
}
