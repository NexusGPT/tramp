import Foundation

/// Every word Paid twice shows, and the pure rules that turn a `DuplicateView` into them.
/// The drawn copy is mockups/tramp-12-screens.html#zs6, verbatim.
enum PaidTwiceCopy {
    static let title = "Paid twice"
    static let back = "Back"
    static let more = "More about these payments"
    static let doublePayment = "Double payment"
    static let twoPurchases = "Two purchases"
    static let refundLead = "If it is a double payment, ask for"
    static let same = "Same"
    static let emptyTitle = "Nothing left to check"
    static let emptyBody = "Every payment made two times has a decision."
    static let retry = "Try again"
    static let working = "…"

    /// "Paid 2 times, 2 days apart" (the same day, 1 day apart).
    static func subtitle(timesPaid: Int, daysApart: Int) -> String {
        let gap: String
        switch daysApart {
        case ...0: gap = "the same day"
        case 1: gap = "1 day apart"
        default: gap = "\(daysApart) days apart"
        }
        return "Paid \(timesPaid) times, \(gap)"
    }

    /// "× 2".
    static func timesMark(_ timesPaid: Int) -> String { "× \(timesPaid)" }

    /// The money to ask back if it is a double payment: every payment after the first.
    static func refundCents(_ d: DuplicateView) -> Int { d.amount.cents * max(d.timesPaid - 1, 1) }

    /// "€1,881.01 back".
    static func refundAmount(_ cents: Int) -> String { EuroParts(cents: cents).full + " back" }

    static func fieldName(_ field: DuplicateViewSharedFieldsItem) -> String {
        switch field {
        case .supplier: return "Supplier"
        case .amount: return "Amount"
        case .reference: return "Reference"
        case .iban: return "Bank account"
        }
    }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// "2026-11-10" → ("10", "Nov"). A date the contract would refuse shows as it came.
    static func dayAndMonth(_ date: String) -> (day: String, month: String) {
        let parts = date.split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), (1...12).contains(m), let d = Int(parts[2]) else {
            return (date, "")
        }
        return (String(d), months[m - 1])
    }

    /// "09:14 · BNP 2204", or the account alone when the bank gave no time.
    static func rowTitle(_ p: DuplicateViewPaymentsItem) -> String {
        guard let time = p.time, !time.isEmpty else { return p.accountLabel }
        return "\(time) · \(p.accountLabel)"
    }

    /// "Invoice LP-4471 matched" for the first; "Same invoice, paid again" for a later one.
    static func rowDetail(_ p: DuplicateViewPaymentsItem, index: Int, firstHasDocument: Bool) -> String {
        if let label = p.documentLabel, !label.isEmpty { return p.matched ? "\(label) matched" : label }
        if index > 0 { return firstHasDocument ? "Same invoice, paid again" : "Same payment, made again" }
        return "No invoice yet"
    }

    /// The state word of a row: "Matched", "Second time", "Third time", or "No invoice".
    static func rowTag(_ p: DuplicateViewPaymentsItem, index: Int) -> String {
        if p.matched { return "Matched" }
        switch index {
        case 0: return "No invoice"
        case 1: return "Second time"
        case 2: return "Third time"
        default: return "Time \(index + 1)"
        }
    }

    /// What a decision recorded, said back to the person.
    static func result(_ verdict: DecideDuplicateBodyVerdict, supplier: String, refundCents: Int) -> String {
        switch verdict {
        case .doublePayment:
            return "Marked as a double payment. Ask \(supplier) for \(EuroParts(cents: refundCents).full) back."
        case .twoPurchases:
            return "Marked as two purchases. Nothing to ask back from \(supplier)."
        }
    }
}
