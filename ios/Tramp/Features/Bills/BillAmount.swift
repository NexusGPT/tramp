import Foundation

/// The words for a bill value the service does not know yet (a draft's total, due date, number or bank
/// account; a foreign bill's euro value). One rule on every bill screen: say what is missing, never a
/// made-up figure (no €0.00, no step count).
enum BillMissing {
    static let amount = "Amount not read yet"
    static let euroRate = "no euro rate yet"
    static let dueDate = "No due date yet"
    static let number = "No number yet"
    static let bankAccount = "No bank account yet"
    /// Why Pay is not offered on a bill with no euro amount.
    static let payNoAmount = "Pay opens once the amount is read."
    static let payNoRate = "Pay opens once a euro rate is known."

    /// "due 12 Dec", or "No due date yet".
    static func due(_ iso: String?, shortDate: (String) -> String) -> String {
        iso.map { "due " + shortDate($0) } ?? dueDate
    }
}

/// An amount in its own currency: a foreign bill's `original`, or a document's read total.
struct OwnAmount: Equatable {
    let cents: Int
    let currency: String

    var isEuro: Bool { currency == "EUR" }

    /// Euros as €1,234.56; another currency as its own amount and code ("2000.00 USD"), never as euros.
    /// The one text for a read total (ReadTotalText) and a bill's own amount.
    var text: String {
        if isEuro { return EuroParts(cents: cents).full }
        return String(format: "%.2f %@", Double(cents) / 100, currency)
    }
}

/// What a bill shows for its amount, from the contract's `amount` (the euro value, null for a draft with no
/// total or a foreign bill with no ECB rate) and `original` (a foreign bill's own amount), CORE-SEAMS-V2
/// "A foreign bill on version 1 screens".
enum BillAmount: Equatable {
    /// A euro bill.
    case euros(Int)
    /// A foreign bill with a rate: the euro value, its own amount beside it.
    case converted(euros: Int, own: OwnAmount)
    /// A foreign bill with no euro rate yet: its own amount and code only, and it says so.
    case noRate(own: OwnAmount)
    /// A draft whose total is not read yet.
    case notRead

    init(euros: Money?, own: OwnAmount?) {
        let foreign = own.flatMap { $0.isEuro ? nil : $0 }
        switch (euros, foreign) {
        case let (euros?, own?): self = .converted(euros: euros.cents, own: own)
        case let (euros?, nil): self = .euros(euros.cents)
        case let (nil, own?): self = .noRate(own: own)
        case (nil, nil): self = .notRead
        }
    }

    /// The euro cents, only when known.
    var euroCents: Int? {
        switch self {
        case .euros(let cents), .converted(let cents, _): return cents
        case .noRate, .notRead: return nil
        }
    }

    /// The amount as one line, for VoiceOver, the journey tests and plain text:
    /// "€1,633.46", "€1,851.85 (2000.00 USD)", "2000.00 USD, no euro rate yet", "Amount not read yet".
    var label: String {
        switch self {
        case .euros(let cents): return EuroParts(cents: cents).full
        case let .converted(cents, own): return "\(EuroParts(cents: cents).full) (\(own.text))"
        case .noRate(let own): return "\(own.text), \(BillMissing.euroRate)"
        case .notRead: return BillMissing.amount
        }
    }

    /// The main figure: the euro amount, else the own amount, else the missing words.
    var mainText: String {
        switch self {
        case .euros(let cents), .converted(let cents, _): return EuroParts(cents: cents).full
        case .noRate(let own): return own.text
        case .notRead: return BillMissing.amount
        }
    }

    /// The small line beside the main figure: the own amount of a converted bill, or "no euro rate yet".
    var note: String? {
        switch self {
        case .euros, .notRead: return nil
        case .converted(_, let own): return own.text
        case .noRate: return BillMissing.euroRate
        }
    }

    /// Why this bill cannot be paid; nil when its euro amount is known.
    var whyNoPay: String? {
        switch self {
        case .euros, .converted: return nil
        case .noRate: return BillMissing.payNoRate
        case .notRead: return BillMissing.payNoAmount
        }
    }
}

extension BillRow {
    var shownAmount: BillAmount {
        BillAmount(euros: amount, own: original.map { OwnAmount(cents: $0.amount.cents, currency: $0.amount.currency) })
    }
}

extension BillDetail {
    var ownAmount: OwnAmount? { original.map { OwnAmount(cents: $0.amount.cents, currency: $0.amount.currency) } }
    var shownAmount: BillAmount { BillAmount(euros: amount, own: ownAmount) }
}
