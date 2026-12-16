import SwiftUI

/// A pair tramp is not sure of (PRD screen table: "confirm or reject a pair"): the rule tramp gives,
/// the document it found, then Confirm or Not this one.
struct PaymentCandidateCard: View {
    let candidate: GetMovementResponseCandidatesItem
    let busy: Bool
    let onDecide: (_ pairId: String, _ confirm: Bool) -> Void

    var body: some View {
        TrampCard {
            VStack(alignment: .leading, spacing: 10) {
                Text("TRAMP FOUND A MATCH").font(TrampType.label).tracking(TrampType.labelTracking)
                    .foregroundColor(TrampColor.muted)
                Text(candidate.rule).font(TrampType.body).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                ForEach(candidate.documents, id: \.id) { doc in
                    Text(Self.line(doc)).font(TrampType.detail).foregroundColor(TrampColor.muted).lineLimit(2)
                }
                if let pairId = candidate.pairIds.first {
                    TrampButtonPair(
                        primary: TrampButton(title: "Confirm", icon: .check, kind: .primary) { onDecide(pairId, true) },
                        secondary: TrampButton(title: "Not this one", kind: .secondary) { onDecide(pairId, false) })
                        .disabled(busy)
                        .padding(.top, 4)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(PaymentA11y.candidate)
    }

    /// "Garage Nordique · €1,731.40 · 15 Oct · GN-0937".
    static func line(_ d: DocumentView) -> String {
        var parts: [String] = [d.supplier ?? d.file.fileName]
        if let t = d.total { parts.append(EuroParts(cents: t.cents).full) }
        if let date = d.date { parts.append(PaymentWording.day(date)) }
        if let n = d.invoiceNumber ?? d.reference { parts.append(n) }
        return parts.joined(separator: " · ")
    }
}

/// "I have no document": the reason, an optional note, then the send to the finance lead.
struct PaymentReasonSheet: View {
    let financeLead: String
    let busy: Bool
    let onSend: (SetReasonBodyCode, String?) -> Void
    let onCancel: () -> Void
    @State private var code: SetReasonBodyCode = .noDocumentExists
    @State private var note = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Why is there no document?").font(TrampType.barTitle).foregroundColor(TrampColor.text)
                Spacer()
                RoundIconButton(icon: .x, label: "Close", diameter: 36, action: onCancel)
            }
            VStack(spacing: 0) {
                ForEach(SetReasonBodyCode.allCases, id: \.self) { option in
                    Button { code = option } label: {
                        HStack(spacing: 12) {
                            Text(PaymentWording.reasonLabel(option)).font(TrampType.body)
                                .foregroundColor(TrampColor.text).frame(maxWidth: .infinity, alignment: .leading)
                            Circle().strokeBorder(code == option ? TrampColor.cyanDeep : TrampColor.muted, lineWidth: 1.5)
                                .background(Circle().fill(code == option ? TrampColor.cyan : .clear).padding(4))
                                .frame(width: 20, height: 20)
                        }
                        .frame(minHeight: TrampMetrics.minTap).contentShape(Rectangle())
                    }
                    .buttonStyle(TrampPressStyle())
                    .accessibilityAddTraits(code == option ? .isSelected : [])
                }
            }
            TextField("A note for \(financeLead) (optional)", text: $note, axis: .vertical)
                .font(TrampType.body).lineLimit(1...3)
                .padding(12)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(TrampColor.cardSecondary))
            TrampButton(title: busy ? "Sending…" : "Send to \(financeLead)", icon: .send, kind: .primary) {
                onSend(code, note)
            }
            .disabled(busy)
            .accessibilityIdentifier(PaymentA11y.reasonSend)
        }
        .padding(TrampMetrics.screenMargin)
        .accessibilityIdentifier(PaymentA11y.reasonSheet)
    }
}

/// The words of the last action that failed, under the card (a red state tag: word and colour).
struct PaymentNotice: View {
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            TrampIcon(name: .circleAlert, size: 14)
            Text(text).font(TrampType.caption).fixedSize(horizontal: false, vertical: true)
        }
        .foregroundColor(.trampDynamic(light: "D63447", dark: "FF6B6B"))
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(Capsule().fill(Color.trampDynamic(light: "FFE4E6", dark: "3A1A1E")))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(PaymentA11y.notice)
    }
}
