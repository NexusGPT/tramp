import XCTest
@testable import Tramp

/// BILL-101…BILL-119: what the Bill screen says, read from the contract's examples. The screen shows
/// the service's verdict; these tests fail when a line, a stage or a permission is computed differently.
final class BillTextTests: XCTestCase {
    private func bill(_ name: String) throws -> BillDetail { try BillStubService.bill(name) }

    func test_BILL101_stageLabels() throws {
        XCTAssertEqual(BillText.stage(try bill("getBill.delvaux-camille-step1")).text, "Step 1 of 2")
        XCTAssertEqual(BillText.stage(try bill("getBill.delvaux-marc-step2")).text, "Step 2 of 2")
        XCTAssertEqual(BillText.stage(try bill("getBill.alone")).text, "1 approval")
        XCTAssertEqual(BillText.stage(try bill("getBill.blocked-needs-second-finance-lead")).text, "Step 1 of 2")
        XCTAssertEqual(BillText.stage(try bill("getBill.elec-benelux-to-pay")).text, "Approved")
        XCTAssertEqual(BillText.stage(try BillStubService.rejected()).text, "Rejected")
        XCTAssertEqual(BillText.subtitle(try bill("getBill.delvaux-camille-step1")), "DT-2026-118 · due 12 Dec")
    }

    /// The drawing (mockup #zs9): Camille now, Marc next, then the payment.
    func test_BILL102_stepsOfCamillesView() throws {
        let lines = BillSteps.lines(try bill("getBill.delvaux-camille-step1"))
        XCTAssertEqual(lines.map(\.name), ["Camille Lefèvre", "Marc Dumont-Vanderstraeten", "Payment from Centre Aurore"])
        XCTAssertEqual(lines.map(\.detail), ["Centre manager · approves now", "Parent finance · bills of €500 and more",
                                             "After both approvals"])
        XCTAssertEqual(lines.map(\.tag), ["You", "Next", nil])
        XCTAssertEqual(lines.map(\.state), [.now, .next, .payment])
        XCTAssertEqual(lines.map(\.accessibilityID), ["bill.step.1", "bill.step.2", "bill.step.payment"])
    }

    /// After Camille approves, the service gives step 2 to Marc; Camille sees it waiting, with no Approve.
    func test_BILL103_afterCamillesApproval() throws {
        let after = try BillStubService.afterCamille()
        let lines = BillSteps.lines(after)
        XCTAssertEqual(lines.map(\.tag), ["Approved", "Waiting", nil])
        XCTAssertEqual(BillText.stage(after).text, "Step 2 of 2")
        XCTAssertFalse(BillText.mayDecide(after))
        XCTAssertEqual(BillText.whyNotYou(after), "Waiting for Marc Dumont-Vanderstraeten to approve.")
        // Marc's own view of the same bill: his step, his Approve.
        let marc = try bill("getBill.delvaux-marc-step2")
        XCTAssertEqual(BillSteps.lines(marc).map(\.tag), ["Approved", "You", nil])
        XCTAssertTrue(BillText.mayDecide(marc))
    }

    /// Org-parts 3: the only finance lead added this €500+ bill; nobody may approve, Invite is offered.
    func test_BILL104_blockedNeedsSecondFinanceLead() throws {
        let blocked = try bill("getBill.blocked-needs-second-finance-lead")
        let lines = BillSteps.lines(blocked)
        XCTAssertEqual(lines.map(\.name), ["Lotte Verhaegen", "Second finance lead"])
        XCTAssertEqual(lines.map(\.detail), ["Added this bill · cannot approve it", "Needed for bills of €500 and more"])
        XCTAssertEqual(lines.map(\.tag), ["Added", "Missing"])
        XCTAssertTrue(BillText.isBlocked(blocked))
        XCTAssertFalse(BillText.mayDecide(blocked))
        XCTAssertNil(BillText.whyNotYou(blocked), "the banner says why; no second line")
    }

    /// Org-parts 2: one approver; the steps become one line and one Approve completes the bill.
    func test_BILL105_approvingAlone() throws {
        let alone = try bill("getBill.alone")
        XCTAssertTrue(BillText.isLone(alone))
        XCTAssertTrue(BillText.mayDecide(alone))
        XCTAssertEqual(BillText.loneDetail(alone),
                       "You are the only person who can approve in Atelier Martin. Invite a second approver to require two.")
        XCTAssertEqual(BillSteps.lines(alone).last?.detail, "After the approval")
    }

    /// High-risk rule: approving your own bill is refused. The service says so; the screen offers no Approve.
    func test_BILL106_ownBillInATeamOffersNoApprove() throws {
        var own = try bill("getBill.delvaux-camille-step1")
        own.approval?.youMayApprove = false
        own.approval?.whyNotYou = .youAddedIt
        XCTAssertFalse(BillText.mayDecide(own))
        XCTAssertEqual(BillText.whyNotYou(own), "You added this bill, so someone else approves it.")
        XCTAssertNotEqual(BillSteps.lines(own).first?.tag, "You")
    }

    /// The warning comes from the service: stamp and amber card while it stands, plain once it is gone.
    func test_BILL107_newBankAccountWarning() throws {
        let warned = try bill("getBill.delvaux-camille-step1")
        XCTAssertEqual(BillText.ibanLabel(warned), "Bank account · changed")
        XCTAssertEqual(BillText.stampText(.newBankAccount), "New bank account")
        let known = try bill("getBill.elec-benelux-to-pay")
        XCTAssertEqual(BillText.ibanLabel(known), "Bank account")
        XCTAssertEqual(BillSteps.lines(known).last?.name, "Payment from BNP 2204")
    }

    func test_BILL108_rejectReasonBounds() {
        XCTAssertNil(BillText.rejectReason(""))
        XCTAssertNil(BillText.rejectReason("   \n "))
        XCTAssertNil(BillText.rejectReason(String(repeating: "x", count: 501)))
        XCTAssertEqual(BillText.rejectReason(String(repeating: "x", count: 500))?.count, 500)
        XCTAssertEqual(BillText.rejectReason("  Wrong bank account \n"), "Wrong bank account")
    }

    func test_BILL109_typedTotals() {
        XCTAssertEqual(BillText.cents(fromTyped: "1633.46"), 163346)
        XCTAssertEqual(BillText.cents(fromTyped: "€1,633.46"), 163346)
        XCTAssertEqual(BillText.cents(fromTyped: "1 633,46"), 163346)
        XCTAssertEqual(BillText.cents(fromTyped: "1633,5"), 163350)
        XCTAssertEqual(BillText.cents(fromTyped: "1633"), 163300)
        XCTAssertNil(BillText.cents(fromTyped: "16.33.46"))
        XCTAssertNil(BillText.cents(fromTyped: "-12"))
        XCTAssertNil(BillText.cents(fromTyped: "12.345"))
        XCTAssertNil(BillText.cents(fromTyped: "abc"))
        XCTAssertEqual(BillText.typedTotal(163346), "1633.46")
        XCTAssertEqual(BillText.typedTotal(163305), "1633.05")
    }

    /// Only changed values are sent; the same IBAN with other spacing is no change.
    func test_BILL110_correctionSendsChangedValuesOnly() throws {
        let original = try bill("getBill.delvaux-camille-step1")
        var values = BillCorrection(original)
        XCTAssertNil(values.body(from: original), "nothing changed, nothing to send")
        values.iban = "be34001994718821"
        XCTAssertNil(values.body(from: original), "same account, other spacing")
        XCTAssertFalse(values.resetsApprovals(from: original))

        values.total = "1633.64"
        let body = try XCTUnwrap(values.body(from: original))
        XCTAssertEqual(body.total, Money(cents: 163364, currency: "EUR"))
        XCTAssertNil(body.iban); XCTAssertNil(body.number); XCTAssertNil(body.dueOn)
        guard case .absent = body.reference else { return XCTFail("reference was not touched") }
        XCTAssertTrue(values.resetsApprovals(from: original))

        values = BillCorrection(original)
        values.reference = ""
        guard case .null = try XCTUnwrap(values.body(from: original)).reference else { return XCTFail("cleared → null") }

        values = BillCorrection(original)
        values.iban = "BE34 0019"
        XCTAssertEqual(values.problem, .iban)
        XCTAssertNil(values.body(from: original))
        values = BillCorrection(original)
        values.dueOn = "12/12/2026"
        XCTAssertEqual(values.problem, .dueOn)
    }

    func test_BILL111_shortDates() {
        XCTAssertEqual(BillText.shortDate("2026-12-12"), "12 Dec")
        XCTAssertEqual(BillText.shortDate("2026-01-05"), "5 Jan")
        XCTAssertEqual(BillText.shortDate("2026-13-05"), "2026-13-05")
    }
}
