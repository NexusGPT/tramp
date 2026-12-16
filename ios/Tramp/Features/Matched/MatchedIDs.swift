import Foundation

/// Accessibility identifiers of Matched, under its own prefix `matched.` (docs/DIGEST.md "Identifier
/// allocation"). The screen root keeps `A11yID.Matched.screen` from FeatureRegistry.swift.
enum MatchedID {
    /// The ring and its two lines: "Centre Aurore · November", "94%", "60 of 64 payments have an invoice".
    static let ring = "matched.ring"
    /// The month chip ("November"); it opens the month list.
    static let month = "matched.month"
    /// One per month of that list: `matched.month.2026-10`.
    static func monthOption(_ month: String) -> String { "matched.month." + month }
    static let searchOpen = "matched.search"
    static let searchField = "matched.searchField"
    static let searchClose = "matched.searchClose"
    /// "All 64".
    static let chipAll = "matched.chip.all"
    /// One per day missing an invoice: `matched.chip.2026-11-10`.
    static func chip(_ date: String) -> String { "matched.chip." + date }
    /// One per payment; its label carries the row's visible words joined.
    static let row = "matched.row"
    /// "No payment matches …" and its Clear button.
    static let empty = "matched.empty"
    static let clearFilters = "matched.clearFilters"
    /// The line that says what went wrong, and its Try again button.
    static let error = "matched.error"
    static let retry = "matched.retry"
}
