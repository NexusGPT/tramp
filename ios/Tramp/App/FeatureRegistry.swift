import Foundation

// tramp · the frozen seam between the app shell (router, session, push) and the 15 screens.
// Root file of the contract lane: screens and shell READ it, nobody else edits it.
// The identifiers are the ones the journey tests read (journeys/cases/J1.md, J2.md, J3.md), verbatim.
// A screen lane may add identifiers ONLY inside its own namespace: "<prefix>.<name>", with the prefix
// of its feature below (docs/DIGEST.md "Identifier allocation"); it declares them in its own folder.

/// The 15 screens of version 1. One folder per feature: Tramp/Features/<folder>/<folder>Screen.swift.
enum Feature: String, CaseIterable {
    case signIn, signUp, toDo, payment, checkDocument, compare, askSupplier, paidTwice, matched, bills, bill, pay, group, rulesPeople, connections

    /// The folder (and the Screen type's prefix) under Tramp/Features/.
    var folder: String {
        switch self {
        case .signIn: return "SignIn"
        case .signUp: return "SignUp"
        case .toDo: return "ToDo"
        case .payment: return "Payment"
        case .checkDocument: return "CheckDocument"
        case .compare: return "Compare"
        case .askSupplier: return "AskSupplier"
        case .paidTwice: return "PaidTwice"
        case .matched: return "Matched"
        case .bills: return "Bills"
        case .bill: return "Bill"
        case .pay: return "Pay"
        case .group: return "Group"
        case .rulesPeople: return "RulesPeople"
        case .connections: return "Connections"
        }
    }

    /// The prefix of every accessibility identifier of this screen.
    var idPrefix: String {
        switch self {
        case .signIn: return "signin"
        case .signUp: return "signup"
        case .toDo: return "todo"
        case .payment: return "payment"
        case .checkDocument: return "check"
        case .compare: return "compare"
        case .askSupplier: return "ask"
        case .paidTwice: return "paidtwice"
        case .matched: return "matched"
        case .bills: return "bills"
        case .bill: return "bill"
        case .pay: return "pay"
        case .group: return "group"
        case .rulesPeople: return "rules"
        case .connections: return "connections"
        }
    }

    /// The lane that builds it (docs/lane-dag.json).
    var lane: String {
        switch self {
        case .signIn: return "ios-sign-in"
        case .signUp: return "ios-sign-up"
        case .toDo: return "ios-to-do"
        case .payment: return "ios-payment"
        case .checkDocument: return "ios-check-document"
        case .compare: return "ios-compare"
        case .askSupplier: return "ios-ask-supplier"
        case .paidTwice: return "ios-paid-twice"
        case .matched: return "ios-matched"
        case .bills: return "ios-bills"
        case .bill: return "ios-bill"
        case .pay: return "ios-pay"
        case .group: return "ios-group"
        case .rulesPeople: return "ios-rules-people"
        case .connections: return "ios-connections"
        }
    }

    /// Every screen's root view carries "<prefix>.screen".
    var screenID: String { idPrefix + ".screen" }

    /// Shown in the menu only with two or more entities (Me.groupShown).
    var needsTwoEntities: Bool { self == .group }
}

/// Where the router can go. The associated values are each screen's inputs: a screen's init takes exactly these.
enum AppRoute: Hashable {
    case signIn
    case signUp
    case toDo(entityId: String?)
    case payment(movementId: String)
    case checkDocument(movementId: String, documentId: String)
    case compare(movementId: String, documentId: String)
    case askSupplier(movementId: String)
    case paidTwice(entityId: String?)
    case matched(entityId: String?, month: String?)
    case bills(entityId: String?, month: String?)
    case bill(billId: String)
    case pay(billId: String)
    case group(month: String?)
    case rulesPeople(entityId: String?)
    case connections

    var feature: Feature {
        switch self {
        case .signIn: return .signIn
        case .signUp: return .signUp
        case .toDo: return .toDo
        case .payment: return .payment
        case .checkDocument: return .checkDocument
        case .compare: return .compare
        case .askSupplier: return .askSupplier
        case .paidTwice: return .paidTwice
        case .matched: return .matched
        case .bills: return .bills
        case .bill: return .bill
        case .pay: return .pay
        case .group: return .group
        case .rulesPeople: return .rulesPeople
        case .connections: return .connections
        }
    }
}

/// Accessibility identifiers the journey tests read. Verbatim from journeys/cases/J1.md, J2.md, J3.md.
enum A11yID {
    enum Nav {
        /// The To do entry of the navigation pill, tappable on every screen.
        static let todo = "nav.todo"
        static let bills = "nav.bills"
        static let paidTwice = "nav.paidtwice"
        static let matched = "nav.matched"
        static let group = "nav.group"
        static let rules = "nav.rules"
        static let connections = "nav.connections"
        /// The pill's fifth slot, drawn "More": opens the menu of the places not on the pill.
        static let more = "nav.more"
    }
    enum ToDo {
        static let screen = "todo.screen"
        /// "Waiting on you · 6 items"
        static let waitingCount = "todo.waitingCount"
        /// The big amount, ONE label, not split at the cents: "€7,706.13".
        static let waitingTotal = "todo.waitingTotal"
        /// One per item; the label carries the row's visible words joined ("Garage Nordique … 31 days late").
        static let row = "todo.row"
        static let actionPayBill = "todo.action.payBill"
    }
    enum Payment {
        static let screen = "payment.screen"
        static let cardSupplier = "payment.card.supplier"
        static let cardAmount = "payment.card.amount"
        static let cardState = "payment.card.state"
        /// "Before it goes to Marc", then "Asked today" after a request.
        static let chase = "payment.chase"
        static let shutter = "payment.shutter"
        static let askSupplier = "payment.askSupplier"
    }
    enum Check {
        static let screen = "check.screen"
        static let summary = "check.summary"
        static let detailSupplier = "check.detail.supplier"
        static let detailTotal = "check.detail.total"
        static let detailDate = "check.detail.date"
        static let detailReference = "check.detail.reference"
        static let matchAndClose = "check.matchAndClose"
    }
    enum Ask {
        static let screen = "ask.screen"
        static let to = "ask.to"
        static let from = "ask.from"
        static let subject = "ask.subject"
        static let body = "ask.body"
        static let attachment = "ask.attachment"
        static let send = "ask.send"
    }
    enum Bills {
        static let screen = "bills.screen"
        static let row = "bills.row"
    }
    enum Bill {
        static let screen = "bill.screen"
        static let supplier = "bill.supplier"
        static let amount = "bill.amount"
        /// "Step 1 of 2", "Step 2 of 2", "Approved".
        static let stage = "bill.stage"
        static let warningNewBankAccount = "bill.warning.newBankAccount"
        static let step1 = "bill.step.1"
        static let step2 = "bill.step.2"
        static let approve = "bill.approve"
        /// NOT on screen before every approval is given.
        static let pay = "bill.pay"
    }
    enum Pay {
        static let screen = "pay.screen"
        static let amount = "pay.amount"
        static let from = "pay.from"
        static let to = "pay.to"
        static let reference = "pay.reference"
        static let balanceAfter = "pay.balanceAfter"
        /// Tappable once; after the tap absent or disabled.
        static let payWithBank = "pay.payWithBank"
        /// The handed-over line, contains "bank".
        static let state = "pay.state"
    }
    enum SignIn { static let screen = "signin.screen" }
    enum SignUp { static let screen = "signup.screen" }
    enum Compare { static let screen = "compare.screen" }
    enum PaidTwice { static let screen = "paidtwice.screen" }
    enum Matched { static let screen = "matched.screen" }
    enum Group { static let screen = "group.screen" }
    enum Rules { static let screen = "rules.screen" }
    enum Connections { static let screen = "connections.screen" }
}

/// Settings a TEST build honours (journeys/cases/J1.md "Launch settings"). Never read in a release build.
enum LaunchSetting {
    static let apiURL = "TRAMP_API_URL"
    static let uiTestSession = "TRAMP_UITEST_SESSION"
    static let cameraFixture = "TRAMP_UITEST_CAMERA_FIXTURE"
    /// The fixture name that makes the shutter return mockups/journeys/photo/images/inv-a.jpg
    /// (ios-payment bundles a copy of that photo inside Features/Payment/; test builds only).
    static let garageNordiqueFixture = "garage-nordique-invoice"
    /// Launch argument pair: -TrampUITest YES
    static let uiTestArgument = "-TrampUITest"
}
