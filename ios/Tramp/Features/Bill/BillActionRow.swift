import SwiftUI

/// The actions under the bill, only those the service allows this person: Approve and Reject on their
/// step, Pay once every approval is given, and Correct a value while the bill is open.
/// Approve and Reject are laid out as `TrampButtonPair` (1.5 : 1, stacked at accessibility sizes) but
/// composed here, because `TrampButtonPair` cannot carry the `bill.approve` identifier the journey reads.
struct BillActionRow: View {
    let model: BillModel
    let bill: BillDetail
    let actions: BillActions
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: TrampMetrics.Space.m) {
            if BillText.mayDecide(bill) {
                pair
            } else if bill.stage == .toPay {
                switch BillText.payOffer(bill) {
                case .blocked(let why):
                    // No euro amount: Pay is not offered; the dimmed button and the line under it say why.
                    TrampButton(title: "Pay", icon: .banknote) {}
                        .disabled(true).opacity(0.45)
                        .accessibilityHint(why)
                        .accessibilityIdentifier("bill.pay.blocked")
                    Text(why).font(TrampType.detail).foregroundColor(TrampColor.muted)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityIdentifier("bill.pay.why")
                case .pay, .none:
                    TrampButton(title: "Pay", icon: .banknote) { actions.pay(bill) }
                        .accessibilityIdentifier(A11yID.Bill.pay)
                }
            } else if let why = BillText.whyNotYou(bill) {
                Text(why).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("bill.whyNotYou")
            }
            if let error = model.actionError {
                Text(error).font(TrampType.detail).foregroundColor(TrampColor.late)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("bill.actionError")
            }
            if BillText.mayCorrect(bill) {
                TrampButton(title: "Correct a value", icon: .pen, kind: .ghost, action: actions.correct)
                    .accessibilityIdentifier("bill.correct")
            }
        }
    }

    private var approve: some View {
        TrampButton(title: model.isWorking ? "Approving…" : "Approve", icon: .check) {
            guard model.canApprove else { return }
            actions.approve()
        }
        .disabled(!model.canApprove)
        .accessibilityIdentifier(A11yID.Bill.approve)
    }

    private var reject: some View {
        TrampButton(title: "Reject", kind: .secondary, action: actions.reject)
            .disabled(model.isWorking)
            .accessibilityIdentifier("bill.reject")
    }

    @ViewBuilder private var pair: some View {
        if typeSize.isAccessibilitySize {
            VStack(spacing: 10) { approve; reject }
        } else {
            GeometryReader { geo in
                HStack(spacing: 10) {
                    approve.frame(width: (geo.size.width - 10) * 0.6)
                    reject
                }
            }
            .frame(height: TrampMetrics.Size.button)
        }
    }
}
