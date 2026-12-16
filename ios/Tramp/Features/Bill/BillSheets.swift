import SwiftUI

/// Reject with a reason: the sheet names the bill, takes 1 to 500 characters, and rejects only on the
/// tap of its own button. Cancel writes nothing.
struct BillRejectSheet: View {
    let bill: BillDetail
    let isWorking: Bool
    var error: String?
    var onReject: (String) -> Void
    var onCancel: () -> Void
    @State private var reason = ""

    var body: some View {
        BillSheetFrame(title: "Reject this bill") {
            Text(BillText.rejectLine(bill))
                .font(TrampType.detail).foregroundColor(TrampColor.muted)
            BillField(label: "Why you reject it", text: $reason, id: "bill.reject.reason",
                      axis: .vertical)
            Text("\(reason.trimmingCharacters(in: .whitespacesAndNewlines).count) of 500")
                .font(TrampType.caption).foregroundColor(TrampColor.muted)
            if let error { Text(error).font(TrampType.detail).foregroundColor(TrampColor.late) }
            TrampButton(title: isWorking ? "Rejecting…" : "Reject the bill", icon: .x) {
                if let r = BillText.rejectReason(reason) { onReject(r) }
            }
            .disabled(BillText.rejectReason(reason) == nil || isWorking)
            .opacity(BillText.rejectReason(reason) == nil ? 0.5 : 1)
            .accessibilityIdentifier("bill.reject.confirm")
            TrampButton(title: "Cancel", kind: .ghost, action: onCancel)
                .accessibilityIdentifier("bill.reject.cancel")
        }
    }
}

/// Correct a value tramp read. Only changed values are sent; a new total or bank account restarts the
/// approvals, and the sheet says so before the tap.
struct BillCorrectSheet: View {
    let bill: BillDetail
    let isWorking: Bool
    var error: String?
    var onSave: (CorrectBillBody) -> Void
    var onCancel: () -> Void
    @State private var values: BillCorrection

    init(bill: BillDetail, isWorking: Bool, error: String?, onSave: @escaping (CorrectBillBody) -> Void,
         onCancel: @escaping () -> Void) {
        self.bill = bill
        self.isWorking = isWorking
        self.error = error
        self.onSave = onSave
        self.onCancel = onCancel
        _values = State(initialValue: BillCorrection(bill))
    }

    var body: some View {
        let body = values.body(from: bill)
        BillSheetFrame(title: "Correct a value") {
            BillField(label: "Bill number", text: $values.number, id: "bill.correct.number")
            BillField(label: values.totalLabel, text: $values.total, id: "bill.correct.total", keyboard: .decimalPad)
            BillField(label: "Due date (year-month-day)", text: $values.dueOn, id: "bill.correct.dueOn")
            BillField(label: "Bank account", text: $values.iban, id: "bill.correct.iban")
            BillField(label: "Payment reference", text: $values.reference, id: "bill.correct.reference")
            if let problem = values.problem {
                Text(Self.wording(problem, currency: values.currency)).font(TrampType.detail).foregroundColor(TrampColor.late)
            } else if values.resetsApprovals(from: bill) {
                Text("A new total or bank account restarts every approval of this bill.")
                    .font(TrampType.detail).foregroundColor(TrampColor.wait)
                    .accessibilityIdentifier("bill.correct.resetNote")
            }
            if let error { Text(error).font(TrampType.detail).foregroundColor(TrampColor.late) }
            TrampButton(title: isWorking ? "Saving…" : "Save the correction", icon: .check) {
                if let body { onSave(body) }
            }
            .disabled(body == nil || isWorking)
            .opacity(body == nil ? 0.5 : 1)
            .accessibilityIdentifier("bill.correct.save")
            TrampButton(title: "Cancel", kind: .ghost, action: onCancel)
        }
    }

    static func wording(_ problem: BillCorrection.Problem, currency: String = "EUR") -> String {
        switch problem {
        case .number: return "The bill number cannot be empty."
        case .total:
            if currency != "EUR" { return "Type the total in \(currency), for example 1633.46." }
            return "Type the total as euros and cents, for example 1633.46."
        case .dueOn: return "Type the due date as year-month-day, for example 2026-12-12."
        case .iban: return "This bank account does not look like an IBAN."
        }
    }
}

/// The frosted sheet both forms share: a title and a scrolling column on the screen ground.
struct BillSheetFrame<Content: View>: View {
    let title: String
    @ViewBuilder let content: () -> Content

    var body: some View {
        ZStack {
            TrampScreenBackground()
            // The title stays above the scrolling column: under it, the scroll edge would blur it.
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(TrampType.screenTitle).foregroundColor(TrampColor.text)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, TrampMetrics.screenMargin)
                    .padding(.top, 28).padding(.bottom, 6)
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) { content() }
                        .padding(.horizontal, TrampMetrics.screenMargin)
                        .padding(.top, 8).padding(.bottom, 28)
                }
            }
        }
        .presentationDetents([.large])
    }
}

/// A labelled text field on a card (mockup `.facts` card shape).
struct BillField: View {
    let label: String
    @Binding var text: String
    let id: String
    var keyboard: UIKeyboardType = .default
    var axis: Axis = .horizontal

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(TrampFont.font(11, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
            TextField(label, text: $text, axis: axis)
                .font(TrampFont.font(13.5, .medium, relativeTo: .subheadline))
                .foregroundColor(TrampColor.text)
                .keyboardType(keyboard)
                .autocorrectionDisabled()
                .lineLimit(axis == .vertical ? 3...8 : 1...1)
                .frame(minHeight: 28)
                .accessibilityIdentifier(id)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }
}
