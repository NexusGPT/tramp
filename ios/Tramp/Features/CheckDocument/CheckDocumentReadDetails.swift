import SwiftUI

/// "4 of 4 details match the payment", then Supplier, Total, Date, Reference.
struct CheckDocumentReadDetails: View {
    let content: CheckDocumentContent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: TrampMetrics.Space.s) {
                TrampIcon(name: content.tone == .ok ? .circleCheck : .circleAlert, size: TrampMetrics.Size.iconSmall)
                Text(content.summary).font(TrampFont.font(12.5, .medium, relativeTo: .subheadline))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundColor(content.tone.color)
            .padding(.horizontal, 2).padding(.top, 2).padding(.bottom, 8)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(content.summary)
            .accessibilityIdentifier(A11yID.Check.summary)
            ForEach(Array(content.details.enumerated()), id: \.element.id) { index, detail in
                DetailCheckRow(label: detail.label, value: detail.value, verdict: detail.verdict,
                               showsSeparator: index < content.details.count - 1)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(detail.read)
                    .accessibilityValue(detail.spoken)
                    .accessibilityIdentifier(detail.id)
            }
        }
    }
}

extension CheckDocumentContent.Tone {
    /// On the dark bar: green, amber or red, each with its word beside it.
    var color: Color {
        switch self {
        case .ok: return TrampColor.ok
        case .warn: return TrampColor.wait
        case .bad: return TrampColor.late
        }
    }
}

extension CheckDocumentContent.Detail {
    /// What a screen reader says after the read value: the detail and its verdict.
    var spoken: String {
        switch verdict {
        case .match: return "\(label), matches the payment"
        case .differ: return "\(label), the payment says \(value)"
        case .missing: return "\(label), not found on the document"
        }
    }
}
