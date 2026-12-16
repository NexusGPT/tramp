import Foundation

/// The words of the Payment screen, built from the contract's values only (dates are YYYY-MM-DD,
/// Europe/Brussels). Pure functions: the screen and the tests read the same sentences.
enum PaymentWording {
    static let title = "Add a document"
    static let pickFile = "Pick a file"
    static let noDocument = "I have no document"
    static let askSupplier = "Ask the supplier"

    enum Tone { case late, waiting, ok, neutral }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                                 "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// "2026-10-17" → "17 Oct". An unreadable date is shown as it came.
    static func day(_ iso: String) -> String {
        let parts = iso.prefix(10).split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]), (1...12).contains(m) else { return iso }
        return "\(d) \(months[m - 1])"
    }

    /// Today in Brussels as the contract writes a date.
    static func today(_ now: Date = Date()) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "Europe/Brussels") ?? .current
        let c = cal.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// "Paid 17 Oct · BNP 2204".
    static func paidLine(_ m: GetMovementResponse) -> String {
        "\(m.direction == .in ? "Received" : "Paid") \(day(m.date)) · \(m.account.label)"
    }

    /// The state under the amount on the card ("31 days late").
    static func stateLine(_ m: GetMovementResponse) -> (text: String, tone: Tone) {
        let days = m.chase?.daysSincePayment
        switch m.state {
        case .late: return (days.map { plural($0, "day") + " late" } ?? "Late", .late)
        case .waiting: return (days.map { "Waiting · " + plural($0, "day") } ?? "Waiting", .waiting)
        case .handedOver: return ("With " + firstName(m.chase?.handOverTo?.name ?? "finance"), .late)
        case .reasonPending: return ("Reason sent", .waiting)
        case .uncertain: return ("Check the match", .waiting)
        case .paidTwice: return ("Paid twice", .late)
        case .matched: return ("Matched", .ok)
        case .noDocumentNeeded: return ("No document needed", .ok)
        case .moneyIn: return ("Money in", .neutral)
        }
    }

    /// "Marc Dumont-Vanderstraeten" → "Marc".
    static func firstName(_ name: String) -> String {
        String(name.split(separator: " ").first ?? Substring(name))
    }

    /// The label of the chase card ("Before it goes to Marc").
    static func chaseTitle(_ c: ChaseView) -> String {
        let who = firstName(c.handOverTo?.name ?? "finance")
        switch c.state {
        case .handedOver: return "Now with " + who
        case .reasonPending: return "Reason waits for " + who
        case .closed: return "Closed"
        case .waiting, .late: return "Before it goes to " + who
        }
    }

    /// "3 days left", "1 day left", "Today"; nil when the item is no longer counting down.
    static func daysLeft(_ c: ChaseView) -> String? {
        guard c.state == .waiting || c.state == .late, let n = c.daysLeftBeforeHandOver else { return nil }
        return n <= 0 ? "Today" : plural(n, "day") + " left"
    }

    /// "Asked 17 Oct · reminded 3 times", "Asked today", "Not asked yet".
    static func chaseFoot(_ c: ChaseView, today: String) -> String {
        guard let asked = c.askedDate else { return "Not asked yet" }
        let when = asked == today ? "Asked today" : "Asked " + day(asked)
        switch c.remindersSent {
        case 0: return when
        case 1: return when + " · reminded once"
        default: return when + " · reminded \(c.remindersSent) times"
        }
    }

    /// The whole chase card as one sentence, for VoiceOver and the journey tests.
    static func chaseLabel(_ c: ChaseView, today: String) -> String {
        var words = [chaseTitle(c)]
        if let left = daysLeft(c) { words.append(left) }
        words.append(chaseFoot(c, today: today))
        if let on = c.handOverOn { words.append("goes over on " + day(on)) }
        return words.joined(separator: ", ")
    }

    static func reasonLabel(_ code: SetReasonBodyCode) -> String {
        switch code {
        case .noDocumentExists: return "There is no document for this payment"
        case .lost: return "The document is lost"
        case .bankFee: return "A bank fee"
        case .ownTransfer: return "A transfer between our own accounts"
        case .other: return "Another reason"
        }
    }

    static func plural(_ n: Int, _ word: String) -> String { "\(n) \(word)\(n == 1 ? "" : "s")" }
}
