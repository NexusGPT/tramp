import XCTest
@testable import Tramp

/// COMPARE-001…COMPARE-019: what the screen shows from the contract's check, and the two writes.
@MainActor
final class CompareTests: XCTestCase {
    override func setUp() { CompareStubService.reset() }

    /// The contract example as it is: only the reference differs.
    func test_COMPARE001_contractExampleShowsOneDifference() throws {
        let sheet = CompareSheet(movement: try CompareFixtures.movement(), added: try CompareFixtures.added())
        XCTAssertEqual(sheet.supplier, "Cabinet Alpha")
        XCTAssertEqual(sheet.paidLine, "Paid 29 Oct · BNP 2204")
        XCTAssertEqual(EuroParts(cents: sheet.amountCents).full, "€817.43")
        XCTAssertEqual(sheet.summary, "1 detail differs")
        XCTAssertEqual(sheet.differing.map(\.kind), [.reference])
        XCTAssertEqual(sheet.differing.first?.onDocument, "INV-2291")
        XCTAssertEqual(sheet.differing.first?.onPayment, "INV-2219")
        XCTAssertEqual(sheet.acceptDifferences, [.reference])
        XCTAssertEqual(sheet.paperDate, "28 Oct 2026")
        XCTAssertEqual(sheet.paperReference, "INV-2291")
        XCTAssertEqual(sheet.paperTotalCents, 81743)
    }

    /// The drawn state of #zs4: "2 details differ", date 28 Oct vs 29 Oct (pin 3) and INV-2291 vs INV-2219 (pin 4).
    func test_COMPARE002_drawnStateShowsTwoDifferencesInPinOrder() throws {
        let sheet = CompareSheet(movement: try CompareFixtures.movement(), added: try CompareFixtures.addedAsDrawn())
        XCTAssertEqual(sheet.summary, "2 details differ")
        XCTAssertEqual(sheet.differing.map(\.pin), [3, 4])
        XCTAssertEqual(sheet.differing.map(\.onDocument), ["28 Oct", "INV-2291"])
        XCTAssertEqual(sheet.differing.map(\.onPayment), ["29 Oct", "INV-2219"])
        XCTAssertEqual(sheet.detail(.total)?.equal, true)
        XCTAssertEqual(sheet.detail(.supplier)?.equal, true)
        XCTAssertEqual(sheet.acceptDifferences, [.date, .reference])
    }

    /// Accept and match sends ONE match call, accepting exactly the differing details, even on a double tap.
    func test_COMPARE003_acceptWritesOnePair() async throws {
        let added = try CompareFixtures.addedAsDrawn()
        CompareStubService.answers["POST /v1/movements/mv_ca20261029/match"] =
            (200, try CompareFixtures.matchAnswer())
        CompareStubService.delay = 0.3
        let api = CompareStubService.client()
        let sheet = CompareSheet(movement: try CompareFixtures.movement(), added: added)
        let model = CompareModel(movementId: "mv_ca20261029", documentId: added.document.id, phase: .ready(sheet))
        async let first = model.accept(api: api)
        async let second = model.accept(api: api)
        let results = await [first, second]
        XCTAssertEqual(results.filter { $0 }.count, 1, "exactly one tap writes")
        let writes = CompareStubService.seen.filter { $0.method != "GET" }
        XCTAssertEqual(writes.map(\.path), ["/v1/movements/mv_ca20261029/match"])
        let body = try JSONDecoder().decode(MatchMovementBody.self, from: try XCTUnwrap(writes.first?.body))
        XCTAssertEqual(body, MatchMovementBody(documentId: "doc_caphoto001", acceptDifferences: [.date, .reference]))
        XCTAssertNil(model.matchFailure)
    }

    /// A refused match shows the contract's words and writes nothing more.
    func test_COMPARE004_refusedMatchShowsWording() async throws {
        let sheet = CompareSheet(movement: try CompareFixtures.movement(), added: try CompareFixtures.added())
        let model = CompareModel(movementId: "mv_ca20261029", documentId: "doc_caphoto001", phase: .ready(sheet))
        let ok = await model.accept(api: CompareStubService.client())
        XCTAssertFalse(ok)
        XCTAssertEqual(model.matchFailure, "This part of tramp is not built yet.")
        XCTAssertFalse(model.matching)
    }

    /// Loading reads the payment and the document's check by id (getDocumentCheck), nothing else and
    /// no write: the screen opens the same way after a reload or a push.
    func test_COMPARE005_loadReadsPaymentAndCheck() async throws {
        CompareStubService.answers["GET /v1/movements/mv_ca20261029"] = (200, try JSONEncoder().encode(try CompareFixtures.movement()))
        CompareStubService.answers["GET /v1/movements/mv_ca20261029/documents/doc_caphoto001"] = (200, try CompareFixtures.checkAnswer())
        let model = CompareModel(movementId: "mv_ca20261029", documentId: "doc_caphoto001")
        await model.load(api: CompareStubService.client())
        guard case let .ready(sheet) = model.phase else { return XCTFail("phase \(model.phase)") }
        XCTAssertEqual(sheet.summary, "1 detail differs")
        XCTAssertEqual(Set(CompareStubService.seen.map { "\($0.method) \($0.path)" }),
                       ["GET /v1/movements/mv_ca20261029", "GET /v1/movements/mv_ca20261029/documents/doc_caphoto001"])
        XCTAssertEqual(CompareStubService.seen.count, 2)
    }

    /// An unknown document answers not_found: the screen shows the contract's words; a payment read that
    /// fails shows its own words even when the check reads fine.
    func test_COMPARE006_failedReads() async throws {
        CompareStubService.answers["GET /v1/movements/mv_ca20261029"] = (200, try JSONEncoder().encode(try CompareFixtures.movement()))
        CompareStubService.answers["GET /v1/movements/mv_ca20261029/documents/doc_unknown"] =
            (404, Data(#"{"error":{"code":"not_found","message":"no such document"}}"#.utf8))
        let unknown = CompareModel(movementId: "mv_ca20261029", documentId: "doc_unknown")
        await unknown.load(api: CompareStubService.client())
        XCTAssertEqual(unknown.phase, .failed("We could not find this."))

        CompareStubService.reset()
        CompareStubService.answers["GET /v1/movements/mv_ca20261029/documents/doc_caphoto001"] = (200, try CompareFixtures.checkAnswer())
        let failing = CompareModel(movementId: "mv_ca20261029", documentId: "doc_caphoto001")
        await failing.load(api: CompareStubService.client())
        XCTAssertEqual(failing.phase, .failed("This part of tramp is not built yet."))
        XCTAssertTrue(CompareStubService.seen.allSatisfy { $0.method == "GET" }, "loading never writes")
    }

    func test_COMPARE007_dateWords() {
        XCTAssertEqual(CompareText.day("2026-10-28"), "28 Oct")
        XCTAssertEqual(CompareText.fullDay("2026-01-05"), "5 Jan 2026")
        XCTAssertEqual(CompareText.day("not a date"), "not a date")
        XCTAssertEqual(CompareText.day("2026-13-01"), "2026-13-01")
        XCTAssertEqual(CompareText.summary(differing: 0), "4 details match")
        XCTAssertEqual(CompareText.summary(differing: 4), "4 details differ")
    }
}
