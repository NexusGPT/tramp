import Foundation

/// Everything Check the document shows, derived from the contract's answers. Pure values, no view.
struct CheckDocumentContent: Equatable {
    struct Detail: Equatable, Identifiable {
        let id: String           // accessibility identifier (A11yID.Check.detail…)
        let label: String        // "Supplier"
        let value: String        // what the row shows: the read value, or the payment's when it differs
        let read: String         // what the document says: the row's accessibility label
        let verdict: DetailCheckRow.Verdict
    }

    enum Tone: Equatable { case ok, warn, bad }

    let supplierName: String
    let paidLine: String         // "Paid 17 Oct · BNP 2204"
    let amountCents: Int
    let status: String           // "Ready to match"
    let summary: String          // "4 of 4 details match the payment"
    let tone: Tone
    let verdict: DocumentCheckVerdict
    let details: [Detail]
    let nextLine: String?        // "Next: Cabinet Alpha, 19 days late"
    let photoURL: URL?

    static func make(check answer: AddDocumentResponse, movement: GetMovementResponse?,
                     todo: GetTodoResponse?, movementId: String) -> CheckDocumentContent {
        let d = answer.check.details
        let supplier = movement?.expected.supplier ?? d.supplier.onPayment ?? d.supplier.onDocument ?? ""
        let paidOn = movement?.expected.paidOn ?? d.date.onPayment
        let paid = paidOn.map { "Paid " + CheckDocumentDay.short($0) } ?? "Paid"
        let paidLine = movement.map { paid + " · " + $0.expected.accountLabel } ?? paid
        let amount = movement?.expected.amount.cents ?? d.total.onPayment?.cents ?? d.total.onDocument?.cents ?? 0
        let (status, summary, tone) = words(for: answer.check)
        return CheckDocumentContent(
            supplierName: supplier, paidLine: paidLine, amountCents: amount,
            status: status, summary: summary, tone: tone, verdict: answer.check.verdict,
            details: details(d), nextLine: next(after: movementId, in: todo),
            photoURL: URL(string: answer.document.file.url))
    }

    private static func words(for check: DocumentCheck) -> (String, String, Tone) {
        let summary = "\(check.equalCount) of 4 details match the payment"
        switch check.verdict {
        case .match: return ("Ready to match", summary, .ok)
        case .differs:
            let n = check.differs.count
            return (n == 1 ? "1 detail differs" : "\(n) details differ", summary, .warn)
        case .unreadable: return ("Could not read it", "tramp could not read this document", .bad)
        }
    }

    private static func details(_ d: DocumentCheckDetails) -> [Detail] {
        let money: (Money?) -> String? = { $0.map { EuroParts(cents: $0.cents).full } }
        var date = d.date.onDocument.map(CheckDocumentDay.short)
        if d.date.equal, let doc = d.date.onDocument, let pay = d.date.onPayment, let shown = date {
            date = shown + (doc < pay ? ", before the payment" : doc == pay ? ", the payment day" : "")
        }
        return [
            row(A11yID.Check.detailSupplier, "Supplier", d.supplier.onDocument, d.supplier.onPayment, d.supplier.equal),
            row(A11yID.Check.detailTotal, "Total", d.total.onDocument?.shownText, money(d.total.onPayment), d.total.equal),
            row(A11yID.Check.detailDate, "Date", date, d.date.onPayment.map(CheckDocumentDay.short), d.date.equal),
            row(A11yID.Check.detailReference, "Reference", d.reference.onDocument, d.reference.onPayment, d.reference.equal),
        ]
    }

    private static func row(_ id: String, _ label: String, _ read: String?, _ expected: String?, _ equal: Bool) -> Detail {
        guard let read, !read.isEmpty else {
            return Detail(id: id, label: label, value: expected ?? "Not found", read: "Not found", verdict: .missing)
        }
        if equal { return Detail(id: id, label: label, value: read, read: read, verdict: .match) }
        return Detail(id: id, label: label, value: expected ?? "", read: read, verdict: .differ(read: read))
    }

    /// The next missing document of the person's To do, after this one.
    private static func next(after movementId: String, in todo: GetTodoResponse?) -> String? {
        for case let .document(item) in todo?.items ?? [] where item.movementId != movementId {
            let when: String
            switch item.state {
            case .late: when = "\(item.daysSincePayment) days late"
            default: when = item.daysSincePayment == 1 ? "paid 1 day ago" : "paid \(item.daysSincePayment) days ago"
            }
            return "Next: \(item.supplier.name), \(when)"
        }
        return nil
    }
}

/// A contract calendar date (YYYY-MM-DD) as the screens write it: "15 Oct". Fixed English months,
/// never the phone's locale, so the words match the drawn screens and the journey tests.
enum CheckDocumentDay {
    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    static func short(_ date: String) -> String {
        let parts = date.split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]),
              (1...12).contains(month) else { return date }
        return "\(day) \(months[month - 1])"
    }
}
