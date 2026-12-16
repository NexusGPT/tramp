import SwiftUI

/// What one "Needs you" stage card shows and where it leads, from a contract `TodoCard` and the items
/// of the same kind (the card names the supplier when it holds one item, as drawn).
struct ToDoCardModel: Hashable, Identifiable {
    var id: TodoCardKind { kind }
    let kind: TodoCardKind
    let cents: Int
    let title: String
    let subtitle: String
    /// The filled share of the tick bar, 0…1.
    let fill: Double
    let footLeft: String
    let footLeftKind: ItemRow.Status
    let footRight: String
    /// Where a tap leads; nil when the card holds nothing.
    let route: AppRoute?

    init(_ card: TodoCard, items: [TodoItem]) {
        kind = card.kind
        cents = card.total.cents
        let n = card.count
        switch card.kind {
        case .document:
            let docs = items.compactMap { if case .document(let d) = $0 { d } else { nil } }
            title = "Documents"
            subtitle = n == 0 ? "Nothing to add" : ToDoText.plural(n, "payment", "payments") + " with no receipt"
            fill = n == 0 ? 0 : Double(card.lateCount) / Double(n)
            (footLeft, footLeftKind) = card.lateCount > 0 ? ("\(card.lateCount) late", .late) : ("\(n) waiting", .neutral)
            footRight = card.lateCount > 0 ? "of \(n)" : ""
            route = docs.first.map { .payment(movementId: $0.movementId) }
        case .bill:
            let bill = items.compactMap { if case .bill(let b) = $0 { b } else { nil } }.first
            title = "Bills"
            if n == 1, let bill {
                subtitle = "\(bill.supplier.name), due \(ToDoText.shortDate(bill.dueOn))"
                fill = Double(bill.step) / Double(max(1, bill.stepsTotal))
                (footLeft, footLeftKind) = ("Step \(bill.step) of \(bill.stepsTotal)", .neutral)
                footRight = ToDoText.plural(bill.daysToDue, "day", "days")
            } else {
                subtitle = n == 0 ? "No bill waits for you" : ToDoText.plural(n, "bill", "bills") + " waiting for you"
                fill = n == 0 ? 0 : 0.5
                (footLeft, footLeftKind) = (n == 0 ? "None" : "\(n) to handle", .neutral)
                footRight = ""
            }
            route = n == 0 ? nil : ShellTab.bills.root
        case .paidTwice:
            let dup = items.compactMap { if case .paidTwice(let p) = $0 { p } else { nil } }.first
            title = "Paid twice"
            if n == 1, let dup {
                let same = dup.sharedFields.contains(.reference) ? "same reference" : "same amount"
                subtitle = "\(dup.supplier.name), \(same)"
                footRight = ToDoText.shortDate(dup.secondPaidOn)
            } else {
                subtitle = n == 0 ? "No double payment" : ToDoText.plural(n, "payment", "payments") + " to check"
                footRight = ""
            }
            fill = n == 0 ? 0 : 1
            (footLeft, footLeftKind) = n == 0 ? ("None", .neutral) : ("\(n) to check", .late)
            route = n == 0 ? nil : ShellTab.paidTwice.root
        case .pair:
            let pair = items.compactMap { if case .pair(let p) = $0 { p } else { nil } }.first
            title = "Pairs"
            if n == 1, let pair {
                let why = pair.rule.contains("similar") ? "similar name" : "to confirm"
                subtitle = "\(pair.supplier.name), \(why)"
                footRight = ToDoText.shortDate(pair.paidOn)
            } else {
                subtitle = n == 0 ? "No pair to confirm" : ToDoText.plural(n, "pair", "pairs") + " to confirm"
                footRight = ""
            }
            // A pair is step 1 of 3: found, confirmed, matched.
            fill = n == 0 ? 0 : 1.0 / 3.0
            (footLeft, footLeftKind) = n == 0 ? ("None", .neutral) : ("To confirm", .waiting)
            route = pair.map { .payment(movementId: $0.movementId) }
        }
    }

    /// The tile colour and icon of each stage (mockup `.tile`).
    var tile: (color: Color, icon: TrampIconName, ink: Bool) {
        switch kind {
        case .document: return (TrampColor.cyan, .fileText, true)
        case .bill: return (TrampColor.orange, .receipt, false)
        case .paidTwice: return (TrampColor.red, .copy, false)
        case .pair: return (TrampColor.violet, .link, false)
        }
    }

    /// The tick bar's fill colour (cyan, orange, red, violet as drawn).
    var barColor: Color { kind == .document ? TrampColor.cyanDeep : tile.color }
}
