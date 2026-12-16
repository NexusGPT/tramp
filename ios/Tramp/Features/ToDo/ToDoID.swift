import Foundation

/// The To do screen's own identifiers, beside the frozen ones of `A11yID.ToDo` (FeatureRegistry.swift).
/// All under the feature's prefix "todo." (docs/DIGEST.md "Accessibility identifiers").
enum ToDoID {
    static let takePhoto = "todo.action.takePhoto"
    static let askSupplier = "todo.action.askSupplier"
    /// The matched card ("60 of 64 payments matched."), opens Matched.
    static let matched = "todo.matched"
    /// "todo.card.document", "todo.card.bill", "todo.card.paid_twice", "todo.card.pair".
    static func card(_ kind: TodoCardKind) -> String { "todo.card." + kind.rawValue }
    /// "See all" and "3 more": show every item of Up next.
    static let seeAll = "todo.seeAll"
    static let more = "todo.upNext.more"
    /// The entity filter: "todo.filter.all", "todo.filter.<entityId>".
    static func filter(_ entityId: String?) -> String { "todo.filter." + (entityId ?? "all") }
    /// The header's entity chip (two or more entities).
    static let entityMenu = "todo.entityMenu"
    static let loading = "todo.loading"
    /// Nothing waits: the done card.
    static let done = "todo.done"
    /// No list could be loaded: the contract's wording and Try again.
    static let error = "todo.error"
    static let retry = "todo.retry"
    /// The line over a list kept from before the connection dropped.
    static let offline = "todo.offline"
    /// The line over a list kept after a refresh failed for another reason.
    static let stale = "todo.stale"
}
