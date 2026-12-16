import Foundation

/// The words and numbers of the Compare screen (mockup tramp-12-screens.html #zs4), derived from the
/// contract's `DocumentCheck`: the screen never decides equal or different itself, the check does.
enum CompareText {
    static let title = "Compare"
    static let accept = "Accept and match"
    static let retake = "Retake"
    static let invoice = "Invoice"
    static let date = "Date"
    static let total = "Total"

    /// "1 detail differs", "2 details differ", or "4 details match" when nothing differs.
    static func summary(differing: Int) -> String {
        switch differing {
        case 0: return "4 details match"
        case 1: return "1 detail differs"
        default: return "\(differing) details differ"
        }
    }

    /// "Paid 29 Oct · BNP 2204".
    static func paidLine(date: String, accountLabel: String) -> String {
        "Paid \(day(date)) · \(accountLabel)"
    }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                                 "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// "2026-10-28" → "28 Oct". A value that is not a calendar date is shown as it came.
    static func day(_ iso: String) -> String {
        guard let (_, m, d) = parts(iso) else { return iso }
        return "\(d) \(months[m - 1])"
    }

    /// "2026-10-28" → "28 Oct 2026".
    static func fullDay(_ iso: String) -> String {
        guard let (y, m, d) = parts(iso) else { return iso }
        return "\(d) \(months[m - 1]) \(y)"
    }

    private static func parts(_ iso: String) -> (Int, Int, Int)? {
        let bits = iso.split(separator: "-")
        guard bits.count == 3, let y = Int(bits[0]), let m = Int(bits[1]), let d = Int(bits[2]),
              (1...12).contains(m), (1...31).contains(d) else { return nil }
        return (y, m, d)
    }
}
