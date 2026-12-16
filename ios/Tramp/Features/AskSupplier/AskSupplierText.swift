import Foundation

/// The words and small rules of the Ask supplier screen (mockup tramp-12-screens.html #zs5).
enum AskSupplierText {
    static let title = "Ask for the invoice"
    static let cancel = "Cancel"
    static let send = "Send"
    static let footnote = "When the supplier replies, tramp reads the invoice and matches it."
    static let attachmentNote = "the details we expect"
    static let sending = "Sending…"
    static let askedToday = "Asked today"
    static let toInvalid = "Enter the supplier's email address."

    /// "For the payment of €1,731.40 on 17 Oct · no invoice" is built by the view from these parts.
    static let contextLead = "For the payment of "
    static func contextTail(paidOn: String) -> String { " on \(shortDate(paidOn)) · no invoice" }

    /// "1 page · the details we expect" / "2 pages · the details we expect".
    static func attachmentDetail(pages: Int) -> String {
        "\(pages) \(pages == 1 ? "page" : "pages") · \(attachmentNote)"
    }

    /// After a send: "Asked today" when the request went out on the day the item was asked,
    /// else "Asked on 17 Nov" (the server's dates, never the phone's clock).
    static func askedLine(askedDate: String?, sentAt: String) -> String {
        guard let askedDate else { return askedToday }
        return sentAt.hasPrefix(askedDate) ? askedToday : "Asked on \(shortDate(askedDate))"
    }

    /// "2026-10-17" → "17 Oct". An unreadable date is shown as it came.
    static func shortDate(_ iso: String) -> String {
        let parts = iso.prefix(10).split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]),
              (1...12).contains(month) else { return iso }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(day) \(months[month - 1])"
    }

    /// A plain address check: one @, a dot in the domain, no spaces. The service checks it again.
    static func isValidEmail(_ value: String) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count <= 254, !trimmed.contains(where: { $0.isWhitespace }) else { return false }
        let halves = trimmed.split(separator: "@", omittingEmptySubsequences: false)
        guard halves.count == 2, !halves[0].isEmpty else { return false }
        let labels = halves[1].split(separator: ".", omittingEmptySubsequences: false)
        return labels.count >= 2 && labels.allSatisfy { !$0.isEmpty } && (labels.last?.count ?? 0) >= 2
    }
}

/// The drafted body split into the message the person edits and the signature shown under it
/// (muted, as drawn). Sending joins them again, so the supplier receives the whole text.
struct DraftBody: Equatable {
    var message: String
    var signature: String

    static let signatureStart = "\n\nKind regards,"

    init(message: String, signature: String) {
        self.message = message
        self.signature = signature
    }

    init(splitting body: String) {
        if let range = body.range(of: Self.signatureStart, options: .backwards) {
            message = String(body[..<range.lowerBound])
            signature = String(body[range.lowerBound...]).trimmingCharacters(in: .newlines)
        } else {
            message = body
            signature = ""
        }
    }

    var joined: String {
        signature.isEmpty ? message : message + "\n\n" + signature
    }
}
