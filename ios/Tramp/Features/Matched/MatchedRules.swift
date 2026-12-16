import Foundation

/// How a payment of the Matched list reads (mockups/tramp-12-screens.html#zs7): its date badge's tone,
/// its detail line and its state tag. Pure: every value comes from the row and today's date.
enum MatchedTone: Equatable { case plain, waiting, late }

struct MatchedRowText: Equatable {
    let detail: String
    let tag: String
    let tone: MatchedTone
}

enum MatchedRules {
    static func text(for row: MovementRow, today: String) -> MatchedRowText {
        switch row.state {
        case .matched:
            return MatchedRowText(detail: matchedDetail(row), tag: "Matched", tone: .plain)
        case .waiting:
            return MatchedRowText(detail: askedDetail(row, today: today) ?? "No invoice yet", tag: "Waiting", tone: .waiting)
        case .late:
            return MatchedRowText(detail: askedDetail(row, today: today) ?? noInvoiceAfter(row, today: today),
                                  tag: "Late", tone: .late)
        case .paidTwice:
            return MatchedRowText(detail: joined(["Paid twice", noInvoiceDays(row, today: today)]), tag: "Late", tone: .late)
        case .handedOver:
            return MatchedRowText(detail: "Handed to parent finance", tag: "Handed over", tone: .late)
        case .reasonPending:
            return MatchedRowText(detail: "Reason to confirm", tag: "To confirm", tone: .waiting)
        case .uncertain:
            return MatchedRowText(detail: "Pair to confirm", tag: "To confirm", tone: .waiting)
        case .noDocumentNeeded:
            return MatchedRowText(detail: "No invoice needed", tag: "Closed", tone: .plain)
        case .moneyIn:
            return MatchedRowText(detail: "Money in", tag: "Money in", tone: .plain)
        }
    }

    /// "Found in mailbox", "Photo by Camille", "File by Marc", else the document's own label.
    static func matchedDetail(_ row: MovementRow) -> String {
        let who = row.matchedBy.map { firstName($0.name) }
        switch row.matchSource {
        case .mailbox: return "Found in mailbox"
        case .photo: return who.map { "Photo by \($0)" } ?? "Photo"
        case .upload: return who.map { "File by \($0)" } ?? "File added"
        case .tramp, .none: return row.documentLabel ?? "Invoice matched"
        }
    }

    /// "Asked today", "Asked 19 Nov", "Asked 5 Nov · reminded twice"; nil when nobody asked yet.
    static func askedDetail(_ row: MovementRow, today: String) -> String? {
        guard let asked = row.askedDate else { return nil }
        let when = asked == today ? "Asked today" : "Asked " + MatchedDates.dayMonth(asked)
        return joined([when, reminded(row.remindersSent)])
    }

    static func reminded(_ count: Int) -> String? {
        switch count {
        case ..<1: return nil
        case 1: return "reminded once"
        case 2: return "reminded twice"
        default: return "reminded \(count) times"
        }
    }

    /// "no invoice after 7 days" (today − payment date); nil on the day itself or later.
    static func noInvoiceDays(_ row: MovementRow, today: String) -> String? {
        let days = MatchedDates.days(from: row.date, to: today)
        guard days > 0 else { return nil }
        return "no invoice after \(days) day\(days == 1 ? "" : "s")"
    }

    static func noInvoiceAfter(_ row: MovementRow, today: String) -> String {
        noInvoiceDays(row, today: today).map { "N" + $0.dropFirst() } ?? "No invoice yet"
    }

    static func firstName(_ name: String) -> String {
        String(name.split(separator: " ").first ?? Substring(name))
    }

    private static func joined(_ parts: [String?]) -> String {
        parts.compactMap { $0 }.joined(separator: " · ")
    }
}
