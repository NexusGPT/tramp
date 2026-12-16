import Foundation

/// The top-level places of the app. The pill shows To do, Bills and Matched; the other four sit
/// behind its fourth slot, More (mockups/tramp-12-screens.html, the pill script: To do · Bills · Matched · More).
enum ShellTab: String, CaseIterable, Hashable {
    case toDo, bills, matched, paidTwice, group, rules, connections

    /// The screen at the bottom of this tab's stack.
    var root: AppRoute {
        switch self {
        case .toDo: return .toDo(entityId: nil)
        case .bills: return .bills(entityId: nil, month: nil)
        case .matched: return .matched(entityId: nil, month: nil)
        case .paidTwice: return .paidTwice(entityId: nil)
        case .group: return .group(month: nil)
        case .rules: return .rulesPeople(entityId: nil)
        case .connections: return .connections
        }
    }

    var title: String {
        switch self {
        case .toDo: return "To do"
        case .bills: return "Bills"
        case .matched: return "Matched"
        case .paidTwice: return "Paid twice"
        case .group: return "Group"
        case .rules: return "Rules and people"
        case .connections: return "Connections"
        }
    }

    /// The navigation identifier (FeatureRegistry.swift `A11yID.Nav`).
    var navID: String {
        switch self {
        case .toDo: return A11yID.Nav.todo
        case .bills: return A11yID.Nav.bills
        case .matched: return A11yID.Nav.matched
        case .paidTwice: return A11yID.Nav.paidTwice
        case .group: return A11yID.Nav.group
        case .rules: return A11yID.Nav.rules
        case .connections: return A11yID.Nav.connections
        }
    }

    /// The lucide icon drawn for this place (the mockup's symbol for it).
    var icon: NavIcon {
        switch self {
        case .toDo: return .listChecks
        case .bills: return .receipt
        case .matched: return .link
        case .paidTwice: return .copy
        case .group: return .building
        case .rules: return .users
        case .connections: return .plug
        }
    }

    /// The three places with their own slot in the pill.
    static let pill: [ShellTab] = [.toDo, .bills, .matched]
    /// The places behind More, in menu order. Group only with two or more entities.
    static func more(groupShown: Bool) -> [ShellTab] {
        groupShown ? [.paidTwice, .group, .rules, .connections] : [.paidTwice, .rules, .connections]
    }

    /// The tab a route opened from outside (a push, a link) belongs to.
    static func home(of route: AppRoute) -> ShellTab? {
        switch route {
        case .payment, .checkDocument, .compare, .askSupplier, .toDo: return .toDo
        case .bill, .pay, .bills: return .bills
        case .matched: return .matched
        case .paidTwice: return .paidTwice
        case .group: return .group
        case .rulesPeople: return .rules
        case .connections: return .connections
        case .signIn, .signUp: return nil
        }
    }
}

/// Identifiers the shell adds under its own namespace `nav.*` (docs/DIGEST.md "Accessibility identifiers").
enum ShellID {
    static let pill = "nav.pill"
    static let more = A11yID.Nav.more
    static let moreMenu = "nav.moreMenu"
    /// Test builds only: the route on top of the shown stack.
    static let route = "nav.route"
}
