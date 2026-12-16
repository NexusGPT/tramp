import SwiftUI

/// A line that says what happened or what went wrong, with its icon so colour never carries it alone.
struct RulesNotice: View {
    let notice: RulesPeopleModel.Notice

    var body: some View {
        let done = notice.kind == .done
        HStack(alignment: .firstTextBaseline, spacing: TrampMetrics.Space.s) {
            TrampIcon(name: done ? .circleCheck : .circleAlert, size: 14)
                .foregroundColor(Self.tint(done ? .ok : .late))
                .alignmentGuide(.firstTextBaseline) { $0[.bottom] - 3 }
            Text(notice.text).font(TrampType.detail).foregroundColor(TrampColor.text)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(done ? RulesID.result : RulesID.error)
    }

    static func tint(_ k: StateTag.Kind) -> Color {
        k.hex.map { .trampDynamic(light: $0.1, dark: $0.3) } ?? TrampColor.text
    }
}

/// Seen by a person who may not change rules (a member, the accountant): the rules, read only.
struct RulesReadOnlyLine: View {
    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: .eye, size: 14).foregroundColor(TrampColor.muted)
            Text(RulesPeopleCopy.readOnly).font(TrampType.detail).foregroundColor(TrampColor.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(RulesID.readOnly)
    }
}

/// The rules did not load: the contract's words and Try again.
struct RulesFailed: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: TrampMetrics.Space.l) {
            RulesNotice(notice: .init(text: text, kind: .problem))
            TrampButton(title: RulesPeopleCopy.retry, icon: .refresh, kind: .secondary, action: retry)
                .accessibilityIdentifier(RulesID.retry)
        }
        .padding(.top, 18)
    }
}

/// First paint while the rules load: the drawn cards, greyed, so the screen keeps its shape.
struct RulesLoading: View {
    static let rules = GetRulesResponse(entityId: "ent_loading", approvalThreshold: Money(cents: 50_000),
                                        remindEveryDays: 5, handOverAfterDays: 14, loneMode: false, sheetLanguage: .fr)

    var body: some View {
        VStack(spacing: 14) {
            RulesThresholdCard(rules: Self.rules, people: [], meId: nil, editable: false)
            RulesChaseCard(every: 5, handOver: 14, editable: false)
        }
        .padding(.top, 18)
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading")
        .accessibilityIdentifier(RulesID.loading)
    }
}
