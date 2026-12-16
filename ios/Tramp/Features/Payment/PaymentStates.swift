import SwiftUI

/// First read in flight: the screen's own shape in quiet blocks (never a lone "Loading" word).
struct PaymentLoading: View {
    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Circle().fill(TrampColor.pill).frame(width: 40, height: 40)
                Spacer()
                Capsule().fill(TrampColor.track).frame(width: 120, height: 12)
                Spacer()
                Circle().fill(TrampColor.pill).frame(width: 40, height: 40)
            }
            .padding(.top, 15)
            RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
                .fill(PaymentStyle.photoGround.opacity(0.85))
                .frame(height: PaymentStyle.cardHeight)
                .overlay(ProgressView().tint(.white))
                .padding(.top, 14)
            RoundedRectangle(cornerRadius: TrampMetrics.Radius.card, style: .continuous)
                .fill(TrampColor.card).frame(height: 100).padding(.top, 54)
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the payment")
    }
}

/// The first read failed: the contract's words for the failure, Try again, and Back.
struct PaymentFailed: View {
    let wording: String
    let onBack: () -> Void
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                RoundIconButton(icon: .arrowLeft, label: "Back", diameter: 40, action: onBack)
                Spacer()
            }
            .padding(.top, 13)
            GlassCard {
                VStack(alignment: .leading, spacing: 12) {
                    TrampIcon(name: .circleAlert, size: 22).foregroundColor(TrampColor.late)
                    Text("This payment did not open").font(TrampType.barTitle).foregroundColor(TrampColor.text)
                    Text(wording).font(TrampType.body).foregroundColor(TrampColor.muted)
                        .fixedSize(horizontal: false, vertical: true)
                    TrampButton(title: "Try again", icon: .refresh, kind: .primary, action: onRetry)
                        .accessibilityIdentifier(PaymentA11y.retry)
                        .padding(.top, 4)
                }
            }
            .padding(.top, 24)
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
    }
}
