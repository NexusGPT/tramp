import Foundation

/// Accessibility identifiers of Paid twice, under its own prefix `paidtwice.` (docs/DIGEST.md
/// "Identifier allocation"). The screen root keeps `A11yID.PaidTwice.screen` from FeatureRegistry.swift.
enum PaidTwiceID {
    static let back = "paidtwice.back"
    static let more = "paidtwice.more"
    /// The glass card: supplier, "Paid 2 times, 2 days apart", the amount and "× 2".
    static let summary = "paidtwice.summary"
    /// One per payment of the pair, in date order.
    static let payment = "paidtwice.payment"
    /// One per shared detail ("Supplier: same").
    static let same = "paidtwice.same"
    /// "If it is a double payment, ask for €1,881.01 back".
    static let refund = "paidtwice.refund"
    static let doublePayment = "paidtwice.doublePayment"
    static let twoPurchases = "paidtwice.twoPurchases"
    /// What the last decision recorded.
    static let result = "paidtwice.result"
    /// The line that says what went wrong (a list that did not load, a decision that failed).
    static let error = "paidtwice.error"
    static let retry = "paidtwice.retry"
    static let empty = "paidtwice.empty"
    static let loading = "paidtwice.loading"
}
