import XCTest
@testable import Tramp

/// ASK-001…ASK-019: the screen's state through the generated client against the contract examples.
@MainActor
final class AskSupplierModelTests: XCTestCase {
    override func setUp() async throws { try AskStubService.reset() }

    private func loaded() async -> AskSupplierModel {
        let model = AskSupplierModel(movementId: "mv_gn20261017", client: AskStubService.client())
        await model.load()
        return model
    }

    func test_ASK001_loadsTheDraftAsAnEmail() async throws {
        let model = await loaded()
        XCTAssertEqual(model.phase, .ready)
        XCTAssertEqual(model.to, "invoices@garagenordique.test")
        XCTAssertEqual(model.draft?.from, "aurore@centres-example.test")
        XCTAssertEqual(model.subject, "Invoice for our payment of €1,731.40")
        XCTAssertTrue(model.body.message.hasPrefix("Hello,\n\nOn 17 October we paid you €1,731.40"))
        XCTAssertEqual(model.body.signature, "Kind regards,\nCamille Lefèvre\nCentre Aurore")
        XCTAssertEqual(model.draft?.attachment.fileName, "expected-document.pdf")
        XCTAssertEqual(model.context, .init(supplierName: "Garage Nordique", cents: 173_140, paidOn: "2026-10-17"))
        XCTAssertTrue(model.canSend)
    }

    /// Loading reads; it never sends. Only `send()` posts to /v1/requests.
    func test_ASK002_loadingAndEditingSendNothing() async throws {
        let model = await loaded()
        model.body.message += "\nThanks."
        model.to = "factures@garagenordique.test"
        XCTAssertEqual(AskStubService.sends.count, 0, "an email left without the Send tap")
        XCTAssertEqual(AskStubService.drafts.count, 1)
    }

    func test_ASK003_sendCarriesTheEditsAndTheTapToken() async throws {
        let model = await loaded()
        model.to = "  factures@garagenordique.test "
        model.subject = "Invoice please"
        model.body.message = "Hello,\n\nPlease send the invoice."
        await model.send()
        let sent = try XCTUnwrap(AskStubService.sends.first?.body)
        let payload = try JSONDecoder().decode(SendRequestBody.self, from: sent)
        XCTAssertEqual(payload.to, "factures@garagenordique.test")
        XCTAssertEqual(payload.subject, "Invoice please")
        XCTAssertEqual(payload.body, "Hello,\n\nPlease send the invoice.\n\nKind regards,\nCamille Lefèvre\nCentre Aurore")
        XCTAssertEqual(payload.tapToken, "tap_8f3a2c91d0e4b7a6")
        XCTAssertEqual(payload.movementId, "mv_gn20261017")
        XCTAssertEqual(model.phase, .sent(askedLine: "Asked today"))
    }

    func test_ASK004_sendDisabledUntilToIsValid() async throws {
        let model = await loaded()
        for bad in ["", "invoices", "invoices@", "@garagenordique.test", "in voices@garage.test", "a@b", "a@b.c", "a@@b-mail.test"] {
            model.to = bad
            XCTAssertFalse(model.canSend, "Send allowed for \(bad.debugDescription)")
            await model.send()
        }
        XCTAssertEqual(AskStubService.sends.count, 0)
        model.to = "invoices@garagenordique.test"
        XCTAssertTrue(model.canSend)
    }

    /// Two taps in a row send one email: the second finds the screen busy, then sent.
    func test_ASK005_doubleTapSendsOnce() async throws {
        let model = await loaded()
        AskStubService.delay = 0.3
        async let first: Void = model.send()
        async let second: Void = model.send()
        _ = await (first, second)
        await model.send()
        XCTAssertEqual(AskStubService.sends.count, 1)
    }

    func test_ASK006_failedSendKeepsTheEditsAndSaysWhy() async throws {
        let model = await loaded()
        model.body.message = "Edited text"
        AskStubService.answers["POST /v1/requests"] = .init(status: 503, body: AskStubService.errorBody("upstream_down"))
        await model.send()
        XCTAssertEqual(model.phase, .ready)
        XCTAssertEqual(model.sendError, "The bank or mailbox is not answering. Try again in a few minutes.")
        XCTAssertEqual(model.body.message, "Edited text")
        XCTAssertTrue(model.canSend)
    }

    /// A used or expired tap token is replaced by a fresh draft token; the edits stay.
    func test_ASK007_refusedTokenIsRenewed() async throws {
        let model = await loaded()
        model.subject = "Kept subject"
        var fresh = try JSONDecoder().decode(DraftRequestResponse.self, from: AskStubService.example("draftRequest.garage-nordique"))
        fresh.tapToken = "tap_renewed000001"
        AskStubService.answers["POST /v1/requests/drafts"] = .init(status: 200, body: try JSONEncoder().encode(fresh))
        AskStubService.answers["POST /v1/requests"] = .init(status: 409, body: AskStubService.errorBody("conflict"))
        await model.send()
        XCTAssertEqual(model.draft?.tapToken, "tap_renewed000001")
        XCTAssertEqual(model.subject, "Kept subject")
        XCTAssertNotNil(model.sendError)
    }

    func test_ASK008_draftFailureShowsTheContractWording() async throws {
        AskStubService.answers["POST /v1/requests/drafts"] = .init(status: 501, body: AskStubService.errorBody("not_built"))
        let model = await loaded()
        XCTAssertEqual(model.phase, .failed("This part of tramp is not built yet."))
        XCTAssertFalse(model.canSend)
    }

    func test_ASK009_paymentFailureStillShowsTheEmail() async throws {
        AskStubService.answers["GET /v1/movements/mv_gn20261017"] = .init(status: 404, body: AskStubService.errorBody("not_found"))
        let model = await loaded()
        XCTAssertEqual(model.phase, .ready)
        XCTAssertNil(model.context)
    }

    func test_ASK010_textRules() {
        XCTAssertEqual(AskSupplierText.shortDate("2026-10-17"), "17 Oct")
        XCTAssertEqual(AskSupplierText.attachmentDetail(pages: 1), "1 page · the details we expect")
        XCTAssertEqual(AskSupplierText.attachmentDetail(pages: 2), "2 pages · the details we expect")
        XCTAssertEqual(AskSupplierText.askedLine(askedDate: "2026-11-17", sentAt: "2026-11-17T09:31:00+01:00"), "Asked today")
        XCTAssertEqual(AskSupplierText.askedLine(askedDate: "2026-10-17", sentAt: "2026-11-17T09:31:00+01:00"), "Asked on 17 Oct")
        let noSignature = DraftBody(splitting: "Hello")
        XCTAssertEqual(noSignature.joined, "Hello")
        let long = String(repeating: "x", count: 250) + "@example.be"
        XCTAssertFalse(AskSupplierText.isValidEmail(long))
    }
}
