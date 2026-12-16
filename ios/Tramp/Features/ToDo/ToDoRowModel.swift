import Foundation

/// What one "Up next" row shows and where it leads, from one contract `TodoItem`.
struct ToDoRowModel: Hashable, Identifiable {
    let id: String
    let title: String
    let detail: String
    let cents: Int
    let status: String
    let statusKind: ItemRow.Status
    let route: AppRoute

    init(_ item: TodoItem) {
        switch item {
        case .document(let d):
            id = d.movementId
            title = d.supplier.name
            detail = "Add a document · Paid \(ToDoText.shortDate(d.paidOn))"
            cents = d.amount.cents
            (status, statusKind) = Self.documentStatus(d)
            route = .payment(movementId: d.movementId)
        case .bill(let b):
            id = b.billId
            title = b.supplier.name
            // A foreign bill: the euro amount on the right, its own amount beside it in the detail.
            let own = b.original.map { OwnAmount(cents: $0.amount.cents, currency: $0.amount.currency) }
            detail = "\(Self.billVerb(b.stage)) · Due \(ToDoText.shortDate(b.dueOn))"
                + (own.flatMap { $0.isEuro ? nil : " · " + $0.text } ?? "")
            cents = b.amount.cents
            (status, statusKind) = Self.billStatus(b)
            route = .bill(billId: b.billId)
        case .paidTwice(let p):
            id = p.duplicateId
            title = p.supplier.name
            detail = "Paid twice · Paid \(ToDoText.shortDate(p.secondPaidOn))"
            cents = p.amount.cents
            (status, statusKind) = ("To check", .late)
            route = .paidTwice(entityId: p.entity.id)
        case .pair(let p):
            id = p.pairId
            title = p.supplier.name
            detail = "Confirm the document · Paid \(ToDoText.shortDate(p.paidOn))"
            cents = p.amount.cents
            (status, statusKind) = ("To confirm", .waiting)
            route = .payment(movementId: p.movementId)
        }
    }

    /// The row's words joined, for VoiceOver and the journey tests ("Garage Nordique … 31 days late").
    var accessibilityLabel: String {
        [title, detail, EuroParts(cents: cents).full, status].joined(separator: ", ")
    }

    private static func documentStatus(_ d: TodoItemDocument) -> (String, ItemRow.Status) {
        switch d.state {
        case .late: return (ToDoText.plural(d.daysSincePayment, "day", "days") + " late", .late)
        case .handedOver: return ("Handed over", .neutral)
        case .reasonPending: return ("Reason sent", .neutral)
        case .waiting:
            guard let left = d.daysLeftBeforeHandOver else { return ("Waiting", .waiting) }
            if left <= 0 { return ("Due today", .waiting) }
            if left == 1 { return ("Due tomorrow", .waiting) }
            return ("\(left) days left", .waiting)
        }
    }

    private static func billVerb(_ stage: BillStage) -> String {
        switch stage {
        case .toCheck: return "Check a bill"
        case .toApprove: return "Approve a bill"
        case .toPay: return "Pay a bill"
        case .paid: return "Paid bill"
        case .rejected: return "Rejected bill"
        }
    }

    private static func billStatus(_ b: TodoItemBill) -> (String, ItemRow.Status) {
        if b.daysToDue < 0 { return (ToDoText.plural(-b.daysToDue, "day", "days") + " late", .late) }
        switch b.stage {
        case .toApprove: return ("Step \(b.step) of \(b.stepsTotal)", .waiting)
        case .toCheck: return ("To check", .waiting)
        case .toPay: return ("To pay", .waiting)
        case .paid: return ("Paid", .ok)
        case .rejected: return ("Rejected", .neutral)
        }
    }
}
