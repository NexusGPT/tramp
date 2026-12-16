import Foundation

/// The words of the Bills screen (mockups/tramp-12-screens.html#s8), built from the contract's fields.
/// Every line a card or the hero shows is made here, so the screen and its tests read one source.
enum BillsText {
    static let title = "Bills"
    static let sectionTitle = "Needs you"
    static let photo = "Photo"
    static let file = "File"
    static let mailbox = "Mailbox"
    static let filter = "Filter"
    static let searchLabel = "Search bills"
    static let searchPrompt = "Supplier name"
    static let retry = "Try again"
    static let emptyLine = "No bills due this month. Add one by photo or file."
    static let noMatch = "No bill matches this search."
    static let adding = "Reading the bill"
    static let pickEntity = "Add the bill to"

    /// "Due this month · 4 bills" (one bill: "1 bill").
    static func dueLine(count: Int) -> String {
        "Due this month · \(count) \(count == 1 ? "bill" : "bills")"
    }

    /// "1 waits for you": the bills whose next approval is this person's (stage to_approve, needsYou).
    static func waitsLine(_ count: Int) -> String? {
        count > 0 ? "\(count) \(count == 1 ? "waits" : "wait") for you" : nil
    }

    /// The card's second line: "Approve · step 1 of 2", "Pay · approved", "Paid · 25 Nov".
    static func stageLine(_ row: BillRow) -> String {
        switch row.stage {
        case .toCheck: return "Check · values read"
        case .toApprove:
            // No step count when the service gives none (a draft with no total).
            guard let step = row.step, let total = row.stepsTotal else { return "Approve" }
            return "Approve · step \(step) of \(total)"
        case .toPay: return "Pay · approved"
        case .paid: return "Paid" + (row.paidOn.map { " · " + shortDate($0) } ?? "")
        case .rejected: return "Rejected"
        }
    }

    /// The card's foot, left: a warning first ("New bank account"), else the stage's state word.
    static func footLine(_ row: BillRow) -> (text: String, isWarning: Bool) {
        if row.warnings.contains(.newBankAccount) { return ("New bank account", true) }
        if row.warnings.contains(.repeatedBill) { return ("Repeated bill", true) }
        switch row.stage {
        case .toCheck: return ("To check", false)
        case .toApprove: return ("Waiting", false)
        case .toPay: return ("Ready", false)
        case .paid: return ("Matched", false)
        case .rejected: return ("Not paid", false)
        }
    }

    /// "To approve €1,633": whole euros, rounded, for the legend under the stage bar.
    static func legend(_ label: String, cents: Int?) -> String {
        guard let cents else { return label }
        return label + " " + wholeEuros(cents)
    }

    static func wholeEuros(_ cents: Int) -> String {
        EuroParts(cents: (cents + 50) / 100 * 100).whole
    }

    /// "2026-12-12" → "12 Dec". An unreadable date is shown as it came.
    static func shortDate(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), (1...12).contains(month), let day = Int(parts[2]) else {
            return iso
        }
        let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(day) \(names[month - 1])"
    }

    /// The card's due date: "12 Dec", or "No due date yet" for a draft.
    static func dueShort(_ iso: String?) -> String {
        iso.map(shortDate) ?? BillMissing.dueDate
    }

    /// The name a filter shows for a stage.
    static func stageName(_ stage: ListBillsStage) -> String {
        switch stage {
        case .toCheck: return "To check"
        case .toApprove: return "To approve"
        case .toPay: return "To pay"
        case .paid: return "Paid"
        case .rejected: return "Rejected"
        }
    }

    /// Search: substring, case- and accent-insensitive ("delvaux", "Élec" both find their bill).
    static func matches(_ row: BillRow, query: String) -> Bool {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard !q.isEmpty else { return true }
        return row.supplier.name.range(of: q, options: [.caseInsensitive, .diacriticInsensitive]) != nil
    }

    /// The words a card says to VoiceOver and to the journey tests, in reading order.
    static func cardLabel(_ row: BillRow) -> String {
        let foot = footLine(row).text
        return [row.supplier.name, row.shownAmount.label, stageLine(row), foot,
                BillMissing.due(row.dueOn, shortDate: shortDate)].joined(separator: ", ")
    }
}
