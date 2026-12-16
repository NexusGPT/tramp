import Foundation

/// The values a person may correct on a bill, as typed. `body` sends only what changed, so a value left
/// alone never resets an approval; a new total or bank account does, and the sheet says so first.
/// A draft's missing total, due date, number or bank account starts empty and may be typed in; left empty
/// it stays missing (nothing is sent). A value the bill holds may be changed, never emptied.
/// The total is typed in the bill's own currency and sent in it: a correction never changes the currency.
struct BillCorrection: Equatable {
    var number: String
    var total: String
    var dueOn: String
    var iban: String
    var reference: String
    /// The currency of the typed total: a foreign bill's own currency, else euros. Never typed.
    let currency: String
    /// The values the bill already held when the sheet opened.
    private let held: Held

    private struct Held: Equatable { let number, total, dueOn, iban: Bool }

    init(_ bill: BillDetail) {
        number = bill.number ?? ""
        total = Self.ownCents(of: bill).map(BillText.typedTotal) ?? ""
        dueOn = bill.dueOn ?? ""
        iban = bill.iban ?? ""
        reference = bill.reference ?? ""
        currency = Self.currency(of: bill)
        held = Held(number: bill.number != nil, total: Self.ownCents(of: bill) != nil,
                    dueOn: bill.dueOn != nil, iban: bill.iban != nil)
    }

    enum Problem: Equatable { case total, dueOn, iban, number }

    /// "Total in euros", or "Total in USD" for a foreign bill.
    var totalLabel: String { currency == "EUR" ? "Total in euros" : "Total in \(currency)" }

    /// The first value that cannot be sent as typed.
    var problem: Problem? {
        if number.trimmed.isEmpty, held.number { return .number }
        if held.total || !total.trimmed.isEmpty, BillText.cents(fromTyped: total).map({ $0 > 0 }) != true { return .total }
        if held.dueOn || !dueOn.trimmed.isEmpty, !Self.isDate(dueOn.trimmed) { return .dueOn }
        if held.iban || !iban.trimmed.isEmpty, !Self.isIbanShape(iban) { return .iban }
        return nil
    }

    /// True when a change would restart the approvals (contract: supplier, total or bank account).
    func resetsApprovals(from bill: BillDetail) -> Bool {
        typedCents != Self.ownCents(of: bill) || Self.compact(iban) != Self.compact(bill.iban ?? "")
    }

    /// The PATCH body with the changed values only; nil when nothing changed or a value is unreadable.
    func body(from bill: BillDetail) -> CorrectBillBody? {
        guard problem == nil else { return nil }
        var body = CorrectBillBody()
        if !number.trimmed.isEmpty, number.trimmed != bill.number { body.number = number.trimmed }
        if let cents = typedCents, cents != Self.ownCents(of: bill) {
            // The bill's own currency, never another: a foreign total goes as ownTotal (the contract
            // refuses a euro `total` on a foreign bill), a euro total as `total`.
            let currency = Self.currency(of: bill)
            if currency == "EUR" {
                body.total = Money(cents: cents, currency: currency)
            } else {
                body.ownTotal = CorrectBillBodyOwnTotal(cents: cents, currency: currency)
            }
        }
        if !dueOn.trimmed.isEmpty, dueOn.trimmed != bill.dueOn { body.dueOn = dueOn.trimmed }
        if !iban.trimmed.isEmpty, Self.compact(iban) != Self.compact(bill.iban ?? "") { body.iban = iban.trimmed }
        let typedReference = reference.trimmed
        if typedReference != (bill.reference ?? "") {
            body.reference = typedReference.isEmpty ? .null : .value(typedReference)
        }
        let nothing = body.number == nil && body.total == nil && body.ownTotal == nil && body.dueOn == nil
            && body.iban == nil
        if nothing, case .absent = body.reference { return nil }
        return body
    }

    /// The typed total in minor units of the bill's currency; nil when empty or unreadable.
    private var typedCents: Int? { total.trimmed.isEmpty ? nil : BillText.cents(fromTyped: total) }

    /// The bill's currency: a foreign bill's own (`original`), else its euro amount's, else euros.
    static func currency(of bill: BillDetail) -> String {
        bill.ownAmount?.currency ?? bill.amount?.currency ?? "EUR"
    }

    /// The total in the bill's own currency, when known.
    static func ownCents(of bill: BillDetail) -> Int? {
        bill.ownAmount?.cents ?? bill.amount?.cents
    }

    static func compact(_ iban: String) -> String { iban.filter { !$0.isWhitespace }.uppercased() }

    /// Two letters, two digits, then 11 to 30 letters or digits (the service checks the rest).
    static func isIbanShape(_ iban: String) -> Bool {
        let c = Array(compact(iban))
        guard (15...34).contains(c.count) else { return false }
        return c[0].isLetter && c[1].isLetter && c[2].isNumber && c[3].isNumber
            && c.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }

    static func isDate(_ text: String) -> Bool {
        let parts = text.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let m = Int(parts[1]), let d = Int(parts[2]), Int(parts[0]) != nil else { return false }
        return (1...12).contains(m) && (1...31).contains(d)
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
