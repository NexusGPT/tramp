import Foundation

/// A total read on a document may be in any listed currency (CORE-SEAMS-V2 "A read amount keeps its currency").
extension DocumentCheckDetailsTotalOnDocument {
    /// Euros show as €1,234.56; another currency shows its own amount and code, never as euros.
    /// The same text as a foreign bill's own amount (OwnAmount).
    var shownText: String { OwnAmount(cents: cents, currency: currency.rawValue).text }
}
