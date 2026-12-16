import Foundation

/// The words and figures of the Bill screen, from the service's answer only. The screen never decides an
/// approval: who may act, which step is current and which warnings stand all come from `BillDetail`.
enum BillText {
    enum Tone: Equatable { case waiting, ok, late, neutral }

    /// "2026-12-12" → "12 Dec". An unreadable date is shown as it came.
    static func shortDate(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]), (1...12).contains(month) else {
            return iso
        }
        let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(day) \(names[month - 1])"
    }

    /// "DT-2026-118 · due 12 Dec"; a draft says what it lacks: "No number yet · No due date yet".
    static func subtitle(_ bill: BillDetail) -> String {
        "\(bill.number ?? BillMissing.number) · \(BillMissing.due(bill.dueOn, shortDate: shortDate))"
    }

    /// The due date on the drawn paper: "Due 12 Dec", or "No due date yet".
    static func paperDue(_ bill: BillDetail) -> String {
        bill.dueOn.map { "Due " + shortDate($0) } ?? BillMissing.dueDate
    }

    /// The stage under the amount: "Step 1 of 2", "1 approval", "Approved", …
    static func stage(_ bill: BillDetail) -> (text: String, tone: Tone) {
        switch bill.stage {
        case .toCheck: return ("To check", .neutral)
        case .toPay: return ("Approved", .ok)
        case .paid: return ("Paid", .ok)
        case .rejected: return ("Rejected", .late)
        case .toApprove:
            // No approval state (a draft with no total): no step count.
            guard let approval = bill.approval else { return ("To approve", .waiting) }
            switch approval.mode {
            case .alone, .oneStep: return ("1 approval", .waiting)
            case .twoSteps, .blockedNeedsSecondFinanceLead, .blockedNeedsApprover:
                let step = approval.currentStep ?? approval.stepsTotal
                return ("Step \(step) of \(approval.stepsTotal)", .waiting)
            }
        }
    }

    static func isLone(_ bill: BillDetail) -> Bool { bill.approval?.mode == .alone }

    static func isBlocked(_ bill: BillDetail) -> Bool {
        guard bill.stage == .toApprove, let mode = bill.approval?.mode else { return false }
        return [.blockedNeedsSecondFinanceLead, .blockedNeedsApprover].contains(mode)
    }

    /// Approve and Reject show only when the service says this person may give the current step.
    static func mayDecide(_ bill: BillDetail) -> Bool {
        bill.stage == .toApprove && bill.approval?.youMayApprove == true && !isBlocked(bill)
    }

    /// What the Bill screen offers to pay: nothing before stage to_pay; on an approved bill, Pay, or a
    /// Pay that is not offered with the reason (no euro amount: not read yet, or no euro rate yet).
    enum PayOffer: Equatable { case none, pay, blocked(String) }

    static func payOffer(_ bill: BillDetail) -> PayOffer {
        guard bill.stage == .toPay else { return .none }
        if let why = bill.shownAmount.whyNoPay { return .blocked(why) }
        return .pay
    }

    /// Correct a value: never on a paid or rejected bill.
    static func mayCorrect(_ bill: BillDetail) -> Bool { ![.paid, .rejected].contains(bill.stage) }

    /// Why Approve is not offered, in the person's words; nil when nothing needs saying.
    static func whyNotYou(_ bill: BillDetail) -> String? {
        guard bill.stage == .toApprove, let approval = bill.approval, !approval.youMayApprove, !isBlocked(bill) else {
            return nil
        }
        switch approval.whyNotYou {
        case .youAddedIt: return "You added this bill, so someone else approves it."
        case .notYourStep:
            let current = approval.steps.first { $0.step == approval.currentStep }
            if let name = current?.expected?.name { return "Waiting for \(name) to approve." }
            return "Waiting for the next approval."
        case .needsFinanceLead: return "A finance lead gives this approval."
        case .alreadyApproved: return "You already approved this bill."
        case .readOnlyRole: return "You can read this bill. You cannot approve it."
        case .notInStage, .none: return nil
        }
    }

    /// The lone line (org-parts drawing 2): one approver in the organisation.
    static func loneDetail(_ bill: BillDetail) -> String {
        "You are the only person who can approve in \(bill.entity.name). Invite a second approver to require two."
    }

    /// The blocked line (org-parts drawing 3).
    static let blockedLine = "This bill waits for a second finance lead."
    static let blockedNoApproverLine = "This bill waits for a person who can approve it."

    /// "Parent finance · bills of €500 and more" → "bills of €500 and more"; the rule's own words.
    static func ruleScope(_ rule: String) -> String? {
        guard let range = rule.range(of: " · ") else { return nil }
        return String(rule[range.upperBound...])
    }

    /// The first fact card: "Bank account · changed" when the service warns of a new account.
    static func ibanLabel(_ bill: BillDetail) -> String {
        bill.warnings.contains(.newBankAccount) ? "Bank account · changed" : "Bank account"
    }

    /// The bank account card's value: the IBAN, or "No bank account yet" for a draft.
    static func ibanValue(_ bill: BillDetail) -> String { bill.iban ?? BillMissing.bankAccount }

    /// The reject sheet's line: "Delvaux … · €1,633.46 · DT-2026-118", a missing value in words.
    static func rejectLine(_ bill: BillDetail) -> String {
        "\(bill.supplier.name) · \(bill.shownAmount.label) · \(bill.number ?? BillMissing.number)"
    }

    static func stampText(_ warning: BillWarning) -> String {
        switch warning {
        case .newBankAccount: return "New bank account"
        case .repeatedBill: return "Repeated bill"
        }
    }

    /// The reason a person types to reject: 1 to 500 characters once trimmed (contract RejectBillBody).
    static func rejectReason(_ typed: String) -> String? {
        let reason = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        return (1...500).contains(reason.count) ? reason : nil
    }

    /// A typed total in euros → integer cents: "1633.46", "1 633,46", "€1,633.46". Nil when unreadable.
    static func cents(fromTyped typed: String) -> Int? {
        var text = typed.replacingOccurrences(of: "€", with: "").filter { !$0.isWhitespace }
        if text.contains(",") && !text.contains(".") {
            let pieces = text.split(separator: ",", omittingEmptySubsequences: false)
            if pieces.count == 2, pieces[1].count <= 2 { text = pieces.joined(separator: ".") }
        }
        text = text.replacingOccurrences(of: ",", with: "")
        let pieces = text.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...2).contains(pieces.count), let whole = Int(pieces[0]), whole >= 0,
              pieces[0].allSatisfy(\.isNumber) else { return nil }
        guard pieces.count == 2 else { return whole * 100 }
        let fraction = String(pieces[1])
        guard (1...2).contains(fraction.count), fraction.allSatisfy(\.isNumber), let f = Int(fraction) else { return nil }
        return whole * 100 + (fraction.count == 1 ? f * 10 : f)
    }

    /// "163346" cents → "1633.46", the form a person edits.
    static func typedTotal(_ cents: Int) -> String {
        let rest = cents % 100
        return "\(cents / 100).\(rest < 10 ? "0" : "")\(rest)"
    }
}
