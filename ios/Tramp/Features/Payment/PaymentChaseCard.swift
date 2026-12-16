import SwiftUI

/// Identifiers this lane adds under its own prefix (docs/DIGEST.md "Accessibility identifiers").
enum PaymentA11y {
    static let pickFile = "payment.pickFile"
    static let noDocument = "payment.noDocument"
    static let menu = "payment.menu"
    static let back = "payment.back"
    static let notice = "payment.notice"
    static let candidate = "payment.candidate"
    static let confirmPair = "payment.candidate.confirm"
    static let rejectPair = "payment.candidate.reject"
    static let retry = "payment.retry"
    static let reasonSheet = "payment.reason.sheet"
    static let reasonSend = "payment.reason.send"
    static let noCamera = "payment.noCamera"
    static let noCameraPickFile = "payment.noCamera.pickFile"
}

/// The chase card (mockup `.card.chase`): who gets the payment next and when, as a bar of the days
/// left, then when the supplier was asked and the day it goes over.
struct PaymentChaseCard: View {
    let chase: ChaseView
    let today: String
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // Large text: each line pair stacks, so no word is ever broken.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline))
        TrampCard {
            VStack(alignment: .leading, spacing: 0) {
                layout {
                    Text(PaymentWording.chaseTitle(chase).uppercased())
                        .font(TrampType.label).tracking(TrampType.labelTracking)
                        .foregroundColor(TrampColor.muted).fixedSize(horizontal: false, vertical: true)
                    if !typeSize.isAccessibilitySize { Spacer(minLength: 8) }
                    if let left = PaymentWording.daysLeft(chase) {
                        Text(left).font(TrampFont.font(12, .medium, relativeTo: .caption))
                            .foregroundColor(TrampColor.text).fixedSize()
                    }
                }
                ChaseBar(daysLeft: chase.daysLeftBeforeHandOver ?? 0, over: chase.state == .handedOver)
                    .padding(.top, 12)
                layout {
                    Text(PaymentWording.chaseFoot(chase, today: today)).fixedSize(horizontal: false, vertical: true)
                    if !typeSize.isAccessibilitySize { Spacer(minLength: 8) }
                    if let on = chase.handOverOn { Text(PaymentWording.day(on)).fixedSize() }
                }
                .font(TrampType.detail).foregroundColor(TrampColor.muted)
                .padding(.top, 10)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(PaymentWording.chaseLabel(chase, today: today))
        .accessibilityIdentifier(A11yID.Payment.chase)
    }
}

/// The days still left as empty segments after a warm bar of the time already gone (at most seven
/// segments, so a long wait never crowds the bar).
private struct ChaseBar: View {
    let daysLeft: Int
    let over: Bool

    var body: some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(PaymentStyle.chaseFill)
                .shadow(color: Color(trampHex: "FF6B6B").opacity(0.35), radius: 7)
                .frame(maxWidth: .infinity)
            ForEach(0..<(over ? 0 : min(max(daysLeft, 0), 7)), id: \.self) { _ in
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .fill(PaymentStyle.chaseEmpty)
                    .frame(width: 23)
            }
        }
        .frame(height: 12)
    }
}
