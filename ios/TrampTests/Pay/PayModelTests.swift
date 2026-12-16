import XCTest
@testable import Tramp

/// PAY-101…PAY-119: the Pay screen's state against the generated client and the contract examples.
/// High-risk rows (money): Pay before every approval sends nothing (PAY-102); two taps at the same
/// moment create exactly one payment order (PAY-103). Both were seen red on a broken guard
/// (docs/lanes/ios-pay.result.md "Red first").
@MainActor
final class PayModelTests: XCTestCase {
    override func setUp() async throws { try PayStubService.reset() }

    private func loaded(_ billId: String = PayStubService.billId) async -> PayModel {
        let model = PayModel(billId: billId, client: PayStubService.client())
        await model.load()
        return model
    }

    func test_PAY101_approvedBillShowsTheDrawnValues() async throws {
        let model = await loaded()
        XCTAssertEqual(model.phase, .ready)
        XCTAssertTrue(model.canPay)
        let bill = try XCTUnwrap(model.bill)
        XCTAssertEqual(PayText.summary(bill), "Bill EB-5521 · due 15 Dec · approved by Camille and Marc")
        XCTAssertEqual(EuroParts(cents: try XCTUnwrap(bill.payment).amount.cents).full, "€1,092.18")
        XCTAssertEqual(EuroParts(cents: try XCTUnwrap(bill.payment?.balanceAfter).cents).full, "€18,407.55")
        XCTAssertEqual(PayText.entityInitials("Centre Aurore"), "AU")
        XCTAssertEqual(PayText.entityInitials("Centre médical Aurore-Saint-Gilles-Forest"), "AU")
        XCTAssertEqual(PayText.entityInitials("Lumen"), "LU")
        XCTAssertEqual(Orb.initials(of: "Elec Benelux Energie NV"), "EB")
        XCTAssertEqual(PayText.account(try XCTUnwrap(bill.payment).from.account), "BNP Paribas Fortis · BE12 •••• 2204")
        XCTAssertTrue(PayStubService.orders.isEmpty, "opening the screen created a payment")
    }

    /// High-risk: a bill at step 1 of 2 cannot be paid, and a tap sends no request at all.
    func test_PAY102_stepOneOfTwoIsRefusedAndSendsNothing() async throws {
        let step1 = try PayStubService.bill("getBill.delvaux-camille-step1")
        try PayStubService.setBill(step1)
        PayStubService.answers["POST /v1/bills/\(step1.billId)/payment-order"] = .init(
            status: 201, body: try PayStubService.example("createPaymentOrder.elec-benelux"))
        let model = await loaded(step1.billId)
        XCTAssertEqual(model.phase, .ready)
        XCTAssertFalse(model.canPay)
        XCTAssertEqual(PayText.summary(try XCTUnwrap(model.bill)), "Bill DT-2026-118 · due 12 Dec · step 1 of 2")
        let link = await model.pay()
        XCTAssertNil(link)
        XCTAssertEqual(PayStubService.orders.count, 0, "a bill at step 1 of 2 reached the payment route")
        XCTAssertEqual(model.handOff, .none)
    }

    /// High-risk: two taps at the same moment give exactly one payment order; the second sends nothing.
    func test_PAY103_twoTapsAtOnceCreateOneOrder() async throws {
        let model = await loaded()
        PayStubService.delay = 0.4
        async let first = model.pay()
        async let second = model.pay()
        let links = await [first, second]
        XCTAssertEqual(PayStubService.orders.count, 1, "two taps sent \(PayStubService.orders.count) payment orders")
        XCTAssertEqual(links.compactMap { $0 }.map(\.absoluteString), ["https://bank.example/approve/abc123"])
        XCTAssertEqual(model.handOff, .withBank(link: "https://bank.example/approve/abc123"))
        XCTAssertFalse(model.canPay)
        let third = await model.pay()
        XCTAssertNil(third)
        XCTAssertEqual(PayStubService.orders.count, 1, "a tap after the hand-off sent another order")
    }

    func test_PAY104_bankRefusalShowsTheDetailsToCopy() async throws {
        PayStubService.answers["POST \(PayStubService.orderPath)"] = .init(status: 201, body: try PayStubService.refusedAnswer())
        let model = await loaded()
        let link = await model.pay()
        XCTAssertNil(link)
        guard case .refused(let details) = model.handOff else { return XCTFail("no copy-details state: \(model.handOff)") }
        XCTAssertEqual(PayText.clipboard(details),
                       "Elec Benelux Energie NV\nBE62 5100 0754 7060\n+++090/1122/33417+++\n€1,092.18")
        XCTAssertFalse(model.canPay)
    }

    func test_PAY105_conflictShowsTheExistingOrder() async throws {
        let model = await loaded()
        var paid = try PayStubService.bill()
        paid.paymentOrder = BillDetailPaymentOrder(state: .handedToBankApp, createdAt: "2026-11-17T10:05:00+01:00",
                                                   bankLink: "https://bank.example/approve/abc123")
        try PayStubService.setBill(paid)
        PayStubService.answers["POST \(PayStubService.orderPath)"] = .init(status: 409, body: PayStubService.errorBody("conflict"))
        _ = await model.pay()
        XCTAssertEqual(model.handOff, .withBank(link: "https://bank.example/approve/abc123"))
        XCTAssertFalse(model.canPay)
    }

    func test_PAY106_reopenedScreenNeverOffersPayAgain() async throws {
        for (state, expected) in [(BillDetailPaymentOrderState.handedToBankApp, PayModel.HandOff.withBank(link: nil)),
                                  (.seenOnBank, .paid)] {
            var bill = try PayStubService.bill()
            bill.paymentOrder = BillDetailPaymentOrder(state: state, createdAt: "2026-11-17T10:05:00+01:00")
            try PayStubService.setBill(bill)
            let model = await loaded()
            XCTAssertEqual(model.handOff, expected)
            XCTAssertFalse(model.canPay)
            _ = await model.pay()
        }
        var refused = try PayStubService.bill()
        refused.paymentOrder = BillDetailPaymentOrder(state: .refusedByBank, createdAt: "2026-11-17T10:05:00+01:00")
        try PayStubService.setBill(refused)
        let model = await loaded()
        XCTAssertEqual(model.handOff, .refused(.init(beneficiary: "Elec Benelux Energie NV", iban: "BE62 5100 0754 7060",
                                                     reference: "+++090/1122/33417+++", cents: 109218)))
        XCTAssertEqual(PayStubService.orders.count, 0)
    }

    func test_PAY107_failedCallUnlocksWithTheContractWording() async throws {
        PayStubService.answers["POST \(PayStubService.orderPath)"] = .init(status: 503, body: PayStubService.errorBody("upstream_down"))
        let model = await loaded()
        _ = await model.pay()
        XCTAssertEqual(model.payError, ErrorWording.text(for: "upstream_down"))
        XCTAssertEqual(model.handOff, .none)
        XCTAssertTrue(model.canPay, "after a failed call the person can try again")
    }

    func test_PAY108_unreadableBillShowsTheContractWording() async throws {
        PayStubService.answers["GET \(PayStubService.billPath)"] = .init(status: 404, body: PayStubService.errorBody("not_found"))
        let model = await loaded()
        XCTAssertEqual(model.phase, .failed(ErrorWording.text(for: "not_found")))
        XCTAssertFalse(model.canPay)
    }

    func test_PAY109_onlyAnHttpsLinkLeavesTheApp() {
        XCTAssertNotNil(PayModel.safeURL("https://bank.example/approve/abc123"))
        XCTAssertNil(PayModel.safeURL("http://bank.example/approve"))
        XCTAssertNil(PayModel.safeURL("javascript:alert(1)"))
        XCTAssertNil(PayModel.safeURL(nil))
        XCTAssertEqual(PayText.joined(["Camille"]), "Camille")
        XCTAssertEqual(PayText.joined(["Ana", "Camille", "Marc"]), "Ana, Camille and Marc")
    }
}
