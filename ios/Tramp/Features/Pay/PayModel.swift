import Foundation
import Observation

/// The one state of the Pay screen. It reads the bill (its `payment` part is the preview) and creates
/// the payment order only from `pay()`, which only the Pay button calls. Two guards keep a payment
/// single: `canPay` is false before every approval, and `pay()` locks the hand-off BEFORE its first
/// await, so a second tap arriving while the first is in flight sends nothing.
@MainActor
@Observable
final class PayModel {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready
    }

    /// Where the payment stands after the person's tap (or as the bill already says on opening).
    enum HandOff: Equatable {
        case none
        case paying
        case withBank(link: String?)
        case refused(CopyDetails)
        case paid
    }

    /// The details a person types into their own bank app when the bank refused the order.
    struct CopyDetails: Equatable {
        let beneficiary: String
        /// nil when neither the preview nor the bill holds one (a draft): shown as words, never made up.
        let iban: String?
        let reference: String
        /// Euro cents; nil when the bill has no euro amount: shown as words, never €0.00.
        let cents: Int?
    }

    let billId: String
    private let client: TrampClient

    private(set) var phase: Phase = .loading
    private(set) var bill: BillDetail?
    private(set) var handOff: HandOff = .none
    private(set) var payError: String?

    init(billId: String, client: TrampClient) {
        self.billId = billId
        self.client = client
    }

    /// Approved (stage to_pay), with a euro amount, previewed, no order yet, and no tap in flight.
    /// A bill with no euro amount (a draft's total not read, a foreign bill with no rate) is never paid.
    var canPay: Bool {
        guard phase == .ready, handOff == .none, let bill, bill.amount != nil else { return false }
        return bill.stage == .toPay && bill.payment != nil && bill.paymentOrder == nil
    }

    /// Why Pay is not offered, for its button and the line under it; nil when it is (or a hand-off shows).
    var whyNoPay: String? {
        guard !canPay, handOff == .none, let bill else { return nil }
        return bill.shownAmount.whyNoPay ?? PayText.notApproved
    }

    func load() async {
        if bill == nil { phase = .loading }
        do {
            let fresh = try await client.getBill(billId: billId)
            bill = fresh
            handOff = Self.handOff(of: fresh)
            phase = .ready
        } catch {
            if bill == nil { phase = .failed(Self.wording(error)) }
        }
    }

    /// Creates the one payment order of this bill. Returns the bank's approval link to open, if any.
    @discardableResult
    func pay() async -> URL? {
        guard canPay else { return nil }
        handOff = .paying                       // the lock: set before the first await
        payError = nil
        do {
            let answer = try await client.createPaymentOrder(billId: billId, body: CreatePaymentOrderBody())
            switch answer.handOff {
            case .bankLink(let link):
                handOff = .withBank(link: link.url)
                return Self.safeURL(link.url)
            case .copyDetails(let details):
                handOff = .refused(CopyDetails(beneficiary: details.beneficiary, iban: details.iban,
                                               reference: details.reference, cents: details.amount.cents))
                return nil
            case .waitingRelease, .scheduled:
                // The order waits for a release approval, or for its requested date, before the bank (bill-pay.md):
                // reload the bill so the screen shows the order's own state. Their own words come in the next phone round.
                handOff = .paying
                await load()
                return nil
            }
        } catch {
            payError = Self.wording(error)
            handOff = .none
            // A conflict means an order already exists (an earlier tap, another phone): show it.
            if (error as? APIFailure)?.code == "conflict" { await load() }
            return nil
        }
    }

    /// The bill's own order decides the state on opening: a reopened screen never offers Pay again.
    static func handOff(of bill: BillDetail) -> HandOff {
        guard let order = bill.paymentOrder else { return .none }
        switch order.state {
        // An order not yet handed to the bank (waiting for its release step, or prepared in a run) is in progress:
        // the screen never offers Pay again for it.
        case .draft, .prepared: return .paying
        case .handedToBankApp: return .withBank(link: order.bankLink)
        case .seenOnBank: return .paid
        // A cancelled order is no longer live (bill-pay.md "live orders"): the bill can be paid again.
        case .cancelled: return .none
        // A failed order shows the details to pay by hand, as a refused one does.
        case .refusedByBank, .failed:
            let preview = bill.payment
            return .refused(CopyDetails(beneficiary: preview?.to.supplierName ?? bill.supplier.name,
                                        iban: preview?.to.iban ?? bill.iban,
                                        reference: preview?.reference ?? bill.reference ?? "",
                                        cents: preview?.amount.cents ?? bill.amount?.cents))
        }
    }

    /// Only an https link leaves the app (the bank's approval page).
    static func safeURL(_ text: String?) -> URL? {
        guard let text, let url = URL(string: text), url.scheme?.lowercased() == "https" else { return nil }
        return url
    }

    private static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
