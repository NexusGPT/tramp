import SwiftUI

/// The bottom of the Pay screen, by hand-off state: Pay with your bank (disabled before every
/// approval, locked while the tap is in flight), then what happened: with the bank, refused, paid.
struct PayActionArea: View {
    let model: PayModel
    let actions: PayActions

    var body: some View {
        VStack(spacing: 12) {
            switch model.handOff {
            case .none, .paying:
                payButton
                if let error = model.payError {
                    stateLine(error, icon: .circleAlert, color: TrampColor.late, id: A11yID.Pay.error)
                } else if let why = model.whyNoPay {
                    stateLine(why, icon: .clock, color: TrampColor.muted, id: A11yID.Pay.state)
                }
            case .withBank(let link):
                stateLine(PayText.withBank, icon: .circleCheck, color: TrampColor.ok, id: A11yID.Pay.state)
                if PayModel.safeURL(link) != nil {
                    TrampButton(title: PayText.openBank, icon: .landmark, kind: .secondary, action: actions.openBank)
                        .accessibilityIdentifier(A11yID.Pay.openBank)
                }
            case .refused:
                stateLine(PayText.refused, icon: .triangleAlert, color: Orb.Tone.amber.letters, id: A11yID.Pay.state)
                TrampButton(title: PayText.copyDetails, icon: .clipboardCopy, action: actions.copyDetails)
                    .accessibilityIdentifier(A11yID.Pay.copyDetails)
            case .paid:
                stateLine(PayText.paid, icon: .circleCheck, color: TrampColor.ok, id: A11yID.Pay.state)
            }
        }
    }

    private var payButton: some View {
        let busy = model.handOff == .paying
        return TrampButton(title: busy ? PayText.paying : PayText.payWithBank, icon: .landmark, action: actions.pay)
            .disabled(!model.canPay)
            .opacity(model.canPay || busy ? 1 : 0.45)
            .accessibilityHint(model.whyNoPay ?? "")
            .accessibilityIdentifier(A11yID.Pay.payWithBank)
    }

    private func stateLine(_ text: String, icon: TrampIconName, color: Color, id: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            TrampIcon(name: icon, size: 14).alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
            Text(text).font(TrampFont.font(12.5, .medium, relativeTo: .subheadline))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundColor(color)
        .frame(maxWidth: .infinity)
        .multilineTextAlignment(.center)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }
}

/// While the bill loads: the shape of the screen, never a word alone.
struct PayLoadingCard: View {
    var body: some View {
        VStack(spacing: 20) {
            Capsule().fill(TrampColor.track).frame(width: 180, height: 40)
            PayCard {
                VStack(alignment: .leading, spacing: 14) {
                    ForEach([0.5, 0.8, 0.6, 0.45, 0.85, 0.55], id: \.self) { width in
                        Capsule().fill(TrampColor.track).frame(height: 12)
                            .frame(maxWidth: .infinity, alignment: .leading).scaleEffect(x: width, anchor: .leading)
                    }
                }
                .padding(.vertical, 14)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Preparing the payment")
    }
}

/// The bill could not be read: the contract's words and Try again.
struct PayFailureCard: View {
    let words: String
    let onRetry: () -> Void

    var body: some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                Text(words).font(TrampType.body).foregroundColor(TrampColor.text)
                    .accessibilityIdentifier(A11yID.Pay.error)
                TrampButton(title: PayText.tryAgain, icon: .refresh, kind: .secondary, action: onRetry)
            }
        }
    }
}
