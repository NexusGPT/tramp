import XCTest
@testable import Tramp

/// BILL-120…BILL-139: the Bill screen's calls through the generated client, against a fake service.
@MainActor
final class BillModelTests: XCTestCase {
    override func setUp() async throws { try BillStubService.reset() }

    private func loaded() async -> BillModel {
        let model = BillModel(billId: BillStubService.delvaux, client: BillStubService.client())
        await model.load()
        return model
    }

    private func json(_ seen: BillStubService.Seen) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(seen.body)) as? [String: Any])
    }

    /// Journey 3, step 3: Camille approves; the answer moves the bill to "Step 2 of 2, Marc".
    func test_BILL120_approveSendsTheWarningsOnScreenOnce() async throws {
        let model = await loaded()
        XCTAssertEqual(model.phase, .ready)
        XCTAssertTrue(model.canApprove)
        await model.approve()
        let sent = BillStubService.requests(BillStubService.approvePath)
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(try json(sent[0])["warningsShown"] as? [String], ["new_bank_account"])
        let bill = try XCTUnwrap(model.bill)
        XCTAssertEqual(BillText.stage(bill).text, "Step 2 of 2")
        XCTAssertEqual(BillSteps.lines(bill)[1].name, "Marc Dumont-Vanderstraeten")
        XCTAssertFalse(model.canApprove)
        await model.approve()
        XCTAssertEqual(BillStubService.requests(BillStubService.approvePath).count, 1, "no second approval call")
    }

    /// A double tap while the first call is out sends one approval.
    func test_BILL121_doubleTapSendsOneApproval() async throws {
        let model = await loaded()
        BillStubService.delay = 0.3
        async let first: Void = model.approve()
        async let second: Void = model.approve()
        _ = await (first, second)
        XCTAssertEqual(BillStubService.requests(BillStubService.approvePath).count, 1)
    }

    /// The service refuses (the warnings changed under her): the refusal shows and the bill is re-read.
    func test_BILL122_conflictShowsWordingAndRereads() async throws {
        let model = await loaded()
        BillStubService.answers[BillStubService.approvePath] = .init(status: 409, body: BillStubService.errorBody("conflict"))
        await model.approve()
        XCTAssertEqual(model.actionError, ErrorWording.text(for: "conflict"))
        XCTAssertEqual(BillStubService.requests(BillStubService.getPath).count, 2, "the bill was read again")
    }

    /// High-risk rule: the phone never approves what the service does not allow.
    func test_BILL123_noApproveCallWhenTheServiceSaysNo() async throws {
        var own = try BillStubService.bill("getBill.delvaux-camille-step1")
        own.approval?.youMayApprove = false
        own.approval?.whyNotYou = .youAddedIt
        BillStubService.answers[BillStubService.getPath] = .init(status: 200, body: try BillStubService.encode(own))
        let model = await loaded()
        XCTAssertFalse(model.canApprove)
        await model.approve()
        let refused = await model.reject(reason: "Not mine to reject")
        XCTAssertFalse(refused)
        BillStubService.answers[BillStubService.getPath] = .init(status: 200,
            body: try BillStubService.example("getBill.blocked-needs-second-finance-lead"))
        let blocked = await loaded()
        await blocked.approve()
        XCTAssertTrue(BillStubService.seen.filter { $0.method != "GET" }.isEmpty, "no write left the phone")
    }

    func test_BILL124_rejectNeedsAReason() async throws {
        let model = await loaded()
        let blank = await model.reject(reason: "   ")
        XCTAssertFalse(blank)
        XCTAssertTrue(BillStubService.requests(BillStubService.rejectPath).isEmpty)
        let taken = await model.reject(reason: "  Bank account not confirmed by phone  ")
        XCTAssertTrue(taken)
        let sent = BillStubService.requests(BillStubService.rejectPath)
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(try json(sent[0])["reason"] as? String, "Bank account not confirmed by phone")
        XCTAssertEqual(model.bill?.stage, .rejected)
        XCTAssertFalse(model.canApprove)
    }

    func test_BILL125_correctSendsOnlyTheChangedValue() async throws {
        let model = await loaded()
        var values = BillCorrection(try XCTUnwrap(model.bill))
        values.number = "DT-2026-119"
        let body = try XCTUnwrap(values.body(from: try XCTUnwrap(model.bill)))
        let saved = await model.correct(body)
        XCTAssertTrue(saved)
        let sent = BillStubService.requests(BillStubService.correctPath)
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(try json(sent[0]).keys.sorted(), ["number"])
    }

    /// Approving alone: one Approve and the bill is approved.
    func test_BILL126_aloneOneApproveCompletes() async throws {
        var alone = try BillStubService.bill("getBill.alone")
        let aloneId = alone.billId
        BillStubService.answers["GET /v1/bills/\(aloneId)"] = .init(status: 200, body: try BillStubService.encode(alone))
        alone.stage = .toPay
        alone.approval?.currentStep = nil
        alone.approval?.youMayApprove = false
        alone.approval?.whyNotYou = .alreadyApproved
        BillStubService.answers["POST /v1/bills/\(aloneId)/approve"] = .init(status: 200, body: try BillStubService.encode(alone))
        let model = BillModel(billId: aloneId, client: BillStubService.client())
        await model.load()
        await model.approve()
        XCTAssertEqual(BillStubService.requests("POST /v1/bills/\(aloneId)/approve").count, 1)
        XCTAssertEqual(BillText.stage(try XCTUnwrap(model.bill)).text, "Approved")
    }

    func test_BILL127_notBuiltShowsTheContractWording() async throws {
        BillStubService.answers[BillStubService.getPath] = nil
        let model = await loaded()
        XCTAssertEqual(model.phase, .failed("This part of tramp is not built yet."))
    }
}
