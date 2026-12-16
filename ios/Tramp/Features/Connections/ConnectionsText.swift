import Foundation

/// Every word of the Connections screen (drawing #s13, no-Nexus state org-parts #o5), and the
/// calendar words, all in Europe/Brussels.
enum ConnectionsText {
    static let title = "Connections"
    static let refresh = "Read again"
    static let bankAccess = "Bank access"
    static let mailReads = "Reads sender and subject only"
    static let renew = "Renew"
    static let connect = "Connect"
    static let retry = "Try again"
    static let empty = "No company has a bank or mailbox link yet."
    static let offlineTitle = "Photos and files only"
    static let offlineBody = "This copy of tramp has no bank feed. Add payments by photo, by file, or by uploading a bank statement export."
    static let filesTitle = "Bank statement files"
    static let filesDetail = "CODA or CSV from your bank"

    static func summary(_ sending: Int, of total: Int) -> String { "\(sending) of \(total) sources send data" }

    static func toRenew(_ n: Int) -> String { "\(n) to renew" }

    static func lastRead(_ iso: String?, now: Date) -> String {
        guard let iso, let at = instant(iso) else { return "Not read yet" }
        let day = calendar.isDate(at, inSameDayAs: now) ? "today" : dayMonth(at)
        return "Last read \(day), \(time(at))"
    }

    static func providerName(_ p: ConnectionViewProvider) -> String {
        switch p {
        case .belfius: return "Belfius"
        case .bnpParibasFortis: return "BNP Paribas Fortis"
        case .kbc: return "KBC"
        case .ing: return "ING"
        case .gmail: return "Gmail"
        case .outlook: return "Outlook"
        }
    }

    /// Bank: "Belfius". Mailbox: "Gmail · lumen@".
    static func sourceTitle(_ c: ConnectionView) -> String {
        c.kind == .bank ? providerName(c.provider) : "\(providerName(c.provider)) · \(c.label)"
    }

    static func sourceDetail(_ c: ConnectionView) -> String {
        c.kind == .bank ? "Bank account \(c.label)" : mailReads
    }

    /// The state word beside the logo; the colour never carries it alone.
    static func stateWord(_ s: ConnectionViewState) -> String {
        switch s {
        case .connected: return "Live"
        case .endsSoon: return "Ends soon"
        case .expired: return "Ended"
        case .notConnected: return "Not connected"
        case .notAvailable: return "Not available"
        }
    }

    static func days(_ n: Int) -> String { n == 1 ? "1 day" : "\(n) days" }

    /// The orange strip under a bank or mailbox that needs the person.
    static func actionLine(_ c: ConnectionView) -> String? {
        switch c.state {
        case .endsSoon:
            guard let end = c.accessEndsOn else { return "Renew soon or bank movements stop" }
            return "Renew before \(dayMonth(iso: end)) or bank movements stop"
        case .expired:
            if c.kind == .mailbox { return "tramp no longer searches this mailbox" }
            guard let end = c.accessEndsOn else { return "Bank access ended. Renew to read movements again" }
            return "Bank access ended on \(dayMonth(iso: end)). Renew to read movements again"
        case .notConnected:
            return c.kind == .bank ? "Not linked: tramp cannot see this account's movements"
                                   : "Not linked: tramp cannot search this mailbox"
        case .connected, .notAvailable:
            return nil
        }
    }

    static func invoicesFound(_ n: Int) -> String { n == 1 ? "1 invoice found this month" : "\(n) invoices found this month" }

    // MARK: calendar

    static let zone = TimeZone(identifier: "Europe/Brussels") ?? .current
    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }

    static func instant(_ iso: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        if let d = f.date(from: iso) { return d }
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: iso)
    }

    static func time(_ d: Date) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: d)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    static func dayMonth(_ d: Date) -> String {
        let c = calendar.dateComponents([.day, .month], from: d)
        return "\(c.day ?? 1) \(months[(c.month ?? 1) - 1])"
    }

    /// "2026-11-22" → "22 Nov".
    static func dayMonth(iso: String) -> String {
        let bits = iso.split(separator: "-").compactMap { Int($0) }
        guard bits.count == 3, (1...12).contains(bits[1]) else { return iso }
        return "\(bits[2]) \(months[bits[1] - 1])"
    }
}
