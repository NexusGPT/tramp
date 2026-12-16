import Foundation

/// Identifiers of the Pay screen beyond the frozen ones in FeatureRegistry (A11yID.Pay), under its own
/// "pay." prefix (docs/DIGEST.md "Accessibility identifiers"). Declared for the contract owner in the report.
extension A11yID.Pay {
    static let cancel = "pay.cancel"
    static let info = "pay.info"
    static let summary = "pay.summary"
    static let copyReference = "pay.copyReference"
    static let copyDetails = "pay.copyDetails"
    static let details = "pay.details"
    static let openBank = "pay.openBank"
    static let error = "pay.error"
    static let copied = "pay.copied"
}

/// The words and small rules of the Pay screen (mockups/tramp-12-screens.html #zs10).
enum PayText {
    static let title = "Confirm payment"
    static let cancel = "Cancel"
    static let from = "From"
    static let to = "To"
    static let reference = "Reference"
    static let balanceAfter = "Balance after"
    static let payWithBank = "Pay with your bank"
    static let paying = "Opening your bank…"
    static let openBank = "Open your bank app"
    static let copyDetails = "Copy details"
    static let copyReference = "Copy the reference"
    static let footnote = "Your bank app asks you to confirm. tramp never holds the money."
    static let withBank = "With your bank. Confirm the payment in your bank app."
    static let refused = "Your bank did not take this payment. Pay it from your bank app with these details."
    static let paid = "Paid · seen on your bank account"
    static let notApproved = "Pay opens after every approval."
    static let accountLater = "The account shows once the bill is approved"
    static let infoTitle = "How paying works"
    static let infoBody = "tramp prepares the payment and hands it to your bank. Nothing leaves until you confirm it in your bank app. tramp never holds the money."
    static let copied = "Copied"
    static let tryAgain = "Try again"
    static let beneficiary = "Beneficiary"
    static let iban = "IBAN"
    static let amount = "Amount"

    /// "Bill EB-5521 · due 15 Dec · approved by Camille and Marc"; before every approval:
    /// "Bill DT-2026-118 · due 12 Dec · step 1 of 2".
    /// A draft says what it lacks ("No number yet · No due date yet") and shows no step count.
    static func summary(_ bill: BillDetail) -> String {
        let head = "\(bill.number.map { "Bill " + $0 } ?? BillMissing.number) · \(BillMissing.due(bill.dueOn, shortDate: shortDate))"
        guard let approval = bill.approval else { return head }
        let approvers = approval.steps.filter { $0.verdict == .approved }.compactMap { $0.by.map(firstName) }
        if bill.stage == .toPay || bill.stage == .paid, !approvers.isEmpty {
            return head + " · approved by " + joined(approvers)
        }
        if let step = approval.currentStep {
            return head + " · step \(step) of \(approval.stepsTotal)"
        }
        return head
    }

    /// The amount the screen shows: the preview's euro amount once there is one, else the bill's; a
    /// foreign bill's own amount beside it; the missing words when there is no euro amount.
    static func amount(_ bill: BillDetail) -> BillAmount {
        // No euro amount on the bill: the missing words, whatever a preview holds.
        guard let euros = bill.amount else { return bill.shownAmount }
        return BillAmount(euros: bill.payment?.amount ?? euros, own: bill.ownAmount)
    }

    static func firstName(_ person: PersonRef) -> String {
        String(person.name.split(separator: " ").first ?? Substring(person.name))
    }

    /// "Camille", "Camille and Marc", "Ana, Camille and Marc".
    static func joined(_ names: [String]) -> String {
        guard names.count > 1 else { return names.first ?? "" }
        return names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1]
    }

    /// The paying centre's mark, as drawn ("Centre Aurore" → "AU"): the first two letters of the first
    /// capitalised word after the first ("Centre médical Aurore-Saint-Gilles" → "AU"); one word → its first two.
    static func entityInitials(_ name: String) -> String {
        let words = name.split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init)
        let own = words.dropFirst().first { $0.first?.isUppercase == true } ?? words.first ?? name
        return String(own.prefix(2)).uppercased()
    }

    /// "BNP Paribas Fortis · BE12 •••• 2204".
    static func account(_ account: PaymentPreviewFromAccount) -> String {
        "\(account.bankName) · \(account.maskedIban)"
    }

    /// The text "Copy details" puts on the clipboard: one line per detail, ready to paste in a bank app.
    static func clipboard(_ details: PayModel.CopyDetails) -> String {
        [details.beneficiary, ibanText(details), details.reference, amountText(details)].joined(separator: "\n")
    }

    static func ibanText(_ details: PayModel.CopyDetails) -> String { details.iban ?? BillMissing.bankAccount }

    static func amountText(_ details: PayModel.CopyDetails) -> String {
        details.cents.map { EuroParts(cents: $0).full } ?? BillMissing.amount
    }

    /// "2026-12-15" → "15 Dec". An unreadable date is shown as it came.
    static func shortDate(_ iso: String) -> String {
        let parts = iso.prefix(10).split(separator: "-")
        guard parts.count == 3, let month = Int(parts[1]), let day = Int(parts[2]), (1...12).contains(month) else { return iso }
        let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(day) \(months[month - 1])"
    }
}
