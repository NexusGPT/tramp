import Foundation

/// The words of the To do screen, computed from the contract's data only (GetTodoResponse).
/// Pure functions: no clock, no locale. Dates are the contract's YYYY-MM-DD calendar dates.
enum ToDoText {
    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                                 "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    private static let longMonths = ["January", "February", "March", "April", "May", "June", "July",
                                     "August", "September", "October", "November", "December"]

    /// "2026-10-17" → "17 Oct". An unreadable date is shown as it came.
    static func shortDate(_ iso: String) -> String {
        guard let (_, m, d) = parts(iso) else { return iso }
        return "\(d) \(months[m - 1])"
    }

    /// Whole days from `from` to `to` (both YYYY-MM-DD); nil when either is unreadable.
    static func days(from: String, to: String) -> Int? {
        guard let a = date(from), let b = date(to) else { return nil }
        return utc.dateComponents([.day], from: a, to: b).day
    }

    /// "Camille Lefèvre" → "Camille".
    static func firstName(_ name: String) -> String {
        String(name.split(separator: " ").first ?? Substring(name))
    }

    /// "Good morning" before 12:00, "Good afternoon" before 18:00, else "Good evening".
    static func greeting(hour: Int) -> String {
        hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
    }

    static func plural(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n == 1 ? one : many)" }

    /// "6 items" (the emphasis of "Waiting on you · 6 items").
    static func itemCount(_ n: Int) -> String { plural(n, "item", "items") }

    /// "2 late", or nil with no late item.
    static func late(_ n: Int) -> String? { n > 0 ? "\(n) late" : nil }

    /// "oldest paid 17 Oct, 31 days ago".
    static func oldest(paidOn: String?, today: String) -> String? {
        guard let paidOn else { return nil }
        let date = shortDate(paidOn)
        guard let n = days(from: paidOn, to: today) else { return "oldest paid \(date)" }
        let ago = n == 0 ? "today" : n == 1 ? "yesterday" : "\(n) days ago"
        return "oldest paid \(date), \(ago)"
    }

    /// "60 of 64 payments matched." and "4 need you." (empty with nothing open).
    static func matchedLine(_ share: MatchedShare) -> (lead: String, need: String) {
        let open = max(0, share.total - share.matched)
        let lead = "\(share.matched) of \(plural(share.total, "payment", "payments")) matched."
        return (lead, open == 0 ? "" : "\(open) need\(open == 1 ? "s" : "") you.")
    }

    /// The matched card's foot: ("94%", "matched this month", "1 – 30 Nov"). The contract shows the
    /// current calendar month (docs/CONTRACT.md interpretation 7), not the drawn "26 Oct – 1 Dec".
    static func matchedFoot(_ share: MatchedShare) -> (figure: String, words: String, period: String) {
        let period = monthSpan(share.month)
        guard let percent = share.percent else { return ("", "No payment yet this month", period) }
        return ("\(percent)%", "matched this month", period)
    }

    /// "2026-11" → "1 – 30 Nov".
    static func monthSpan(_ month: String) -> String {
        guard let first = date(month + "-01"),
              let range = utc.range(of: .day, in: .month, for: first),
              let m = Int(month.suffix(2)), (1...12).contains(m) else { return month }
        return "1 – \(range.count) \(months[m - 1])"
    }

    /// "2026-11" → "November".
    static func monthName(_ month: String) -> String {
        guard let m = Int(month.suffix(2)), (1...12).contains(m) else { return month }
        return longMonths[m - 1]
    }

    /// The short name of an entity: its kind word dropped ("Centre Aurore" → "Aurore").
    static func shortEntity(_ name: String, kindWord: String?) -> String {
        guard let word = kindWord, name.hasPrefix(word + " "), name.count > word.count + 1 else { return name }
        return String(name.dropFirst(word.count + 1))
    }

    // MARK: dates

    private static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC") ?? .current
        return c
    }()

    private static func parts(_ iso: String) -> (Int, Int, Int)? {
        let p = iso.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, (1...12).contains(p[1]), (1...31).contains(p[2]) else { return nil }
        return (p[0], p[1], p[2])
    }

    private static func date(_ iso: String) -> Date? {
        guard let (y, m, d) = parts(iso) else { return nil }
        return utc.date(from: DateComponents(year: y, month: m, day: d))
    }
}
