import SwiftUI

/// The approval chain of a bill (`.wl .appr`): one white card, one line per step, every initials circle in
/// the one grey, the person who acts now ringed in the text colour (`.st.now .ava`), the last line the
/// payment on a grey tile. The step's state is written in its tag, not only coloured.
struct ApprovalSteps: View {
    struct Step: Identifiable {
        enum State { case now, next, done, waiting, payment }
        let id: String
        let name: String
        let detail: String
        var state: State
        var tag: String?
        var tone: Orb.Tone = .cyan
    }

    let steps: [Step]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
                row(step)
                    .overlay(alignment: .top) {
                        if index > 0 { Rectangle().fill(TrampColor.separator).frame(height: 1) }
                    }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
        .modifier(WebCard())
    }

    private func row(_ step: Step) -> some View {
        HStack(spacing: TrampMetrics.Space.m) {
            if step.state == .payment {
                TrampIcon(name: .landmark, size: TrampMetrics.Size.iconSmall)
                    .foregroundColor(TrampColor.muted)
                    .frame(width: TrampMetrics.Size.orbStep, height: TrampMetrics.Size.orbStep)
                    .background(Circle().fill(TrampColor.chip))
            } else {
                Orb(initials: Orb.initials(of: step.name), tone: step.tone, size: TrampMetrics.Size.orbStep,
                    highlighted: step.state == .now)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(step.name).font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                Text(step.detail).font(TrampType.detail).foregroundColor(TrampColor.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let tag = step.tag { StateTag(text: tag, kind: kind(for: step.state)) }
        }
        .padding(.vertical, TrampMetrics.Space.m)
        .accessibilityElement(children: .combine)
    }

    private func kind(for state: Step.State) -> StateTag.Kind {
        switch state {
        case .now: return .cyan
        case .done: return .ok
        case .waiting: return .waiting
        case .next, .payment: return .neutral
        }
    }
}
