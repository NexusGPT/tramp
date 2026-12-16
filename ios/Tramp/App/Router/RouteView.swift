import SwiftUI

/// The one place a route becomes a screen. Each screen takes exactly its route's inputs
/// (FeatureRegistry.swift). Signed out, every route shows Sign-in or Sign-up, never a screen with data.
struct RouteView: View {
    let route: AppRoute
    @Environment(Session.self) private var session

    var body: some View {
        if session.isSignedIn || route == .signUp {
            screen
        } else {
            SignInScreen()
        }
    }

    @ViewBuilder private var screen: some View {
        switch route {
        case .signIn: SignInScreen()
        case .signUp: SignUpScreen()
        case .toDo(let entityId): ToDoScreen(entityId: entityId)
        case .payment(let movementId): PaymentScreen(movementId: movementId)
        case .checkDocument(let movementId, let documentId): CheckDocumentScreen(movementId: movementId, documentId: documentId)
        case .compare(let movementId, let documentId): CompareScreen(movementId: movementId, documentId: documentId)
        case .askSupplier(let movementId): AskSupplierScreen(movementId: movementId)
        case .paidTwice(let entityId): PaidTwiceScreen(entityId: entityId)
        case .matched(let entityId, let month): MatchedScreen(entityId: entityId, month: month)
        case .bills(let entityId, let month): BillsScreen(entityId: entityId, month: month)
        case .bill(let billId): BillScreen(billId: billId)
        case .pay(let billId): PayScreen(billId: billId)
        case .group(let month): GroupScreen(month: month)
        case .rulesPeople(let entityId): RulesPeopleScreen(entityId: entityId)
        case .connections: ConnectionsScreen()
        }
    }
}
