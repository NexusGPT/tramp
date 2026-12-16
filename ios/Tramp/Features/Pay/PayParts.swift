import SwiftUI

/// One line of the From / To card (mockup `.ft2 .rw`): an initials circle, an upper-case label,
/// the name, and the account under it. The whole line is one accessibility element with every word.
struct PayAccountRow: View {
    let label: String
    let initials: String
    let tone: Orb.Tone
    let name: String
    let detail: String
    let identifier: String

    var body: some View {
        HStack(spacing: 12) {
            Orb(initials: initials, tone: tone)
            VStack(alignment: .leading, spacing: 2) {
                PayLabel(text: label)
                Text(name).font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                Text(detail).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(label), \(name), \(detail)")
        .accessibilityIdentifier(identifier)
    }
}

/// The upper-case small label of a detail ("FROM", "REFERENCE"): 11, tracked 0.08 em, muted.
struct PayLabel: View {
    let text: String
    var body: some View {
        Text(text.uppercased()).font(TrampType.label).tracking(TrampType.labelTracking).foregroundColor(TrampColor.muted)
    }
}

/// The card of the drawing (mockup `.ft2`): card colour, radius 24, padding 4 x 16, rows split by a line.
struct PayCard<Content: View>: View {
    @ViewBuilder let content: () -> Content
    var body: some View {
        TrampCard(cornerRadius: 24, padding: 0) {
            content().padding(.horizontal, TrampMetrics.Space.l).padding(.vertical, TrampMetrics.Space.xs)
        }
    }
}

/// "Reference +++090/1122/33417+++" with its copy button (mockup `.ft2` second card).
struct PayReferenceCard: View {
    let reference: String
    let onCopy: () -> Void

    var body: some View {
        PayCard {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    PayLabel(text: PayText.reference)
                    Text(reference).font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                        .monospacedDigit().textSelection(.enabled)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier(A11yID.Pay.reference)
                Spacer(minLength: 0)
                RoundIconButton(icon: .clipboardCopy, label: PayText.copyReference, diameter: 40, action: onCopy)
                    .accessibilityIdentifier(A11yID.Pay.copyReference)
            }
            .padding(.vertical, 14)
        }
    }
}

/// "Balance after €18,407.55" on the soft green of a good state (mockup `.after`).
struct PayBalanceBar: View {
    let cents: Int

    var body: some View {
        HStack {
            Text(PayText.balanceAfter).font(TrampFont.font(13, .regular, relativeTo: .subheadline))
            Spacer()
            Text(EuroParts(cents: cents).full).font(TrampFont.font(13, .semibold, relativeTo: .subheadline)).monospacedDigit()
        }
        .foregroundColor(TrampColor.ok)
        .padding(.horizontal, TrampMetrics.Space.l).padding(.vertical, TrampMetrics.Space.m)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Orb.Tone.green.background))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(A11yID.Pay.balanceAfter)
    }
}

/// After a bank refusal: the four details to type into the person's own bank app.
struct PayCopyDetailsCard: View {
    let details: PayModel.CopyDetails

    var body: some View {
        PayCard {
            VStack(spacing: 0) {
                line(PayText.beneficiary, details.beneficiary)
                Divider().overlay(TrampColor.separator)
                line(PayText.iban, PayText.ibanText(details))
                Divider().overlay(TrampColor.separator)
                line(PayText.reference, details.reference)
                Divider().overlay(TrampColor.separator)
                line(PayText.amount, PayText.amountText(details))
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Pay.details)
    }

    private func line(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            PayLabel(text: label)
            Text(value).font(TrampFont.font(14.5, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                .monospacedDigit().textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}
