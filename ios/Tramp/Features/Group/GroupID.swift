import Foundation

/// Accessibility identifiers of Group, under its own prefix `group.` (docs/DIGEST.md "Identifier
/// allocation"). The screen root keeps `A11yID.Group.screen` from FeatureRegistry.swift.
enum GroupID {
    /// The hero's amount, ONE label: "€10,706.13".
    static let waitingTotal = "group.waitingTotal"
    /// "Waiting in 3 centres · 11 items".
    static let waitingCount = "group.waitingCount"
    /// One per centre; the label carries the row's visible words joined, its amount included
    /// (docs/lanes/contract-2.result.md item 16).
    static let row = "group.row"
    /// The Renew tag of a row whose bank or mailbox link ends.
    static let renew = "group.renew"
    /// The month chip with the download icon; it opens the list of centres to download.
    static let download = "group.download"
    /// One per centre in that list: `group.download.ent_aurore01`.
    static func downloadEntity(_ id: String) -> String { "group.download." + id }
    /// The line that says the zip is being made, is ready, or failed; and its Open button.
    static let export = "group.export"
    static let exportOpen = "group.exportOpen"
    /// "By late items" / "By amount": the order of the rows.
    static let sort = "group.sort"
    /// The one-entity answer: the group view does not apply.
    static let notShown = "group.notShown"
    static let error = "group.error"
    static let retry = "group.retry"
}
