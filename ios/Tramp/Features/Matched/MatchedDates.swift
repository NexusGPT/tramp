import Foundation

/// Calendar words of Matched, all in Europe/Brussels (docs/CONTRACT.md: dates are Brussels calendar dates).
enum MatchedDates {
    static let zone = TimeZone(identifier: "Europe/Brussels") ?? .current

    static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        c.locale = Locale(identifier: "en_GB")
        return c
    }

    private static let monthNames = ["January", "February", "March", "April", "May", "June", "July",
                                     "August", "September", "October", "November", "December"]
    private static let shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    private static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

    /// "2026-11-26" → (2026, 11, 26); nil when it is not a calendar date.
    static func parts(_ iso: String) -> (year: Int, month: Int, day: Int)? {
        let bits = iso.split(separator: "-").compactMap { Int($0) }
        guard bits.count >= 2, (1...12).contains(bits[1]) else { return nil }
        return (bits[0], bits[1], bits.count > 2 ? bits[2] : 1)
    }

    static func date(_ iso: String) -> Date? {
        guard let p = parts(iso) else { return nil }
        return calendar.date(from: DateComponents(year: p.year, month: p.month, day: p.day))
    }

    /// Today as "YYYY-MM-DD" in Brussels.
    static func today(_ now: Date = Date()) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: now)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 1, c.day ?? 1)
    }

    /// "2026-11-26" → "26".
    static func dayNumber(_ iso: String) -> String { parts(iso).map { String($0.day) } ?? "" }

    /// "2026-11-26" → "Thu".
    static func weekday(_ iso: String) -> String {
        guard let d = date(iso) else { return "" }
        return weekdays[calendar.component(.weekday, from: d) - 1]
    }

    /// "2026-11-19" → "19 Nov".
    static func dayMonth(_ iso: String) -> String {
        guard let p = parts(iso) else { return iso }
        return "\(p.day) \(shortMonths[p.month - 1])"
    }

    /// "2026-11" → "November"; with `withYear`, "November 2026".
    static func monthName(_ month: String, withYear: Bool = false) -> String {
        guard let p = parts(month) else { return month }
        return monthNames[p.month - 1] + (withYear ? " \(p.year)" : "")
    }

    /// Whole days from `from` to `to` (both "YYYY-MM-DD"); 0 when either is unreadable.
    static func days(from: String, to: String) -> Int {
        guard let a = date(from), let b = date(to) else { return 0 }
        return calendar.dateComponents([.day], from: a, to: b).day ?? 0
    }

    /// The `count` months ending at `last` ("2026-11"), newest first.
    static func months(endingAt last: String, count: Int = 12) -> [String] {
        guard let p = parts(last) else { return [last] }
        return (0..<count).map { back in
            let index = p.year * 12 + (p.month - 1) - back
            return String(format: "%04d-%02d", index / 12, index % 12 + 1)
        }
    }
}
