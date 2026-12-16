import XCTest
@testable import Tramp

/// CHECK-001…CHECK-019: what Check the document shows from the contract examples, and what Match and
/// close sends through the generated client.
@MainActor
final class CheckDocumentLogicTests: XCTestCase {
    private typealias F = CheckDocumentFixtures
    private struct NotReady: Error { let load: String }

    private func loaded(_ answers: [String: CheckDocumentStub.Answer]) async -> CheckDocumentModel {
        CheckDocumentStub.reset(answers)
        let model = CheckDocumentModel(movementId: F.movementId, documentId: F.documentId)
        await model.load(api: CheckDocumentStub.client())
        return model
    }

    private func readyContent(_ model: CheckDocumentModel) throws -> CheckDocumentContent {
        guard case .ready(let content) = model.load else { throw NotReady(load: "\(model.load)") }
        return content
    }

    /// The drawn words and values, journey 1 step 3 (journeys/cases/J1.md), from getDocumentCheck.
    func test_CHECK001_fourDetailsFromTheContractExample() async throws {
        let model = await loaded(try F.journeyAnswers())
        let content = try readyContent(model)
        XCTAssertEqual(content.summary, "4 of 4 details match the payment")
        XCTAssertEqual(content.details.map(\.read), ["Garage Nordique", "€1,731.40", "15 Oct, before the payment", "GN-0937"])
        XCTAssertEqual(content.details.map(\.label), ["Supplier", "Total", "Date", "Reference"])
        XCTAssertEqual(content.details.map(\.id), [A11yID.Check.detailSupplier, A11yID.Check.detailTotal,
                                                   A11yID.Check.detailDate, A11yID.Check.detailReference])
        XCTAssertEqual(content.details.map(\.verdict), [.match, .match, .match, .match])
        XCTAssertEqual(content.supplierName, "Garage Nordique")
        XCTAssertEqual(content.paidLine, "Paid 17 Oct · BNP 2204")
        XCTAssertEqual(EuroParts(cents: content.amountCents).full, "€1,731.40")
        XCTAssertEqual(content.status, "Ready to match")
        XCTAssertEqual(content.nextLine, "Next: Cabinet Alpha, 19 days late")
        let reads = Set(CheckDocumentStub.requests.map { "\($0.method) \($0.path)" })
        XCTAssertEqual(reads, ["GET /v1/movements/\(F.movementId)/documents/\(F.documentId)",
                               "GET /v1/movements/\(F.movementId)", "GET /v1/todo"])
        // The photo comes through the example's signed link.
        await model.loadPhoto(files: CheckDocumentStub.session())
        XCTAssertEqual(model.photo, try F.photo())
    }

    /// Match and close drives `matchMovement` once, with the document id and no accepted difference.
    func test_CHECK002_matchAndCloseSendsOnePair() async throws {
        var answers = try F.journeyAnswers()
        answers["POST /v1/movements/\(F.movementId)/match"] = .init(status: 200, body: try F.example("matchMovement.garage-nordique"), delay: 0.3)
        let model = await loaded(answers)
        let api = CheckDocumentStub.client()
        async let first = model.matchAndClose(api: api)
        async let second = model.matchAndClose(api: api) // a double tap while the first runs
        let results = await [first, second]
        XCTAssertEqual(results.filter { $0 }.count, 1, "exactly one tap confirms the pair")
        XCTAssertEqual(model.match, .done)
        let posts = CheckDocumentStub.requests.filter { $0.method == "POST" }
        XCTAssertEqual(posts.map(\.path), ["/v1/movements/\(F.movementId)/match"])
        let body = try JSONDecoder().decode(MatchMovementBody.self, from: try XCTUnwrap(posts.first?.body))
        XCTAssertEqual(body, MatchMovementBody(documentId: F.documentId, acceptDifferences: []))
        let again = await model.matchAndClose(api: api) // after the pair is confirmed
        XCTAssertFalse(again)
        XCTAssertEqual(CheckDocumentStub.requests.filter { $0.method == "POST" }.count, 1)
    }

    /// Wave 2: every route answers 501. The check's failure shows the contract's words; Try again
    /// reloads and shows the check once the route answers.
    func test_CHECK003_notBuiltThenRetry() async throws {
        let model = await loaded([:])
        XCTAssertEqual(model.load, .failed("This part of tramp is not built yet."))
        CheckDocumentStub.reset(try F.journeyAnswers())
        await model.load(api: CheckDocumentStub.client())
        XCTAssertEqual(try readyContent(model).details.count, 4)
    }

    /// A refused match shows the contract's words and lets the person try again.
    func test_CHECK008_refusedMatchCanRetry() async throws {
        var answers = try F.journeyAnswers()
        answers["POST /v1/movements/\(F.movementId)/match"] = nil
        let model = await loaded(answers)
        let failed = await model.matchAndClose(api: CheckDocumentStub.client())
        XCTAssertFalse(failed)
        XCTAssertEqual(model.match, .failed("This part of tramp is not built yet."))
        CheckDocumentStub.reset(try F.journeyAnswers())
        let retried = await model.matchAndClose(api: CheckDocumentStub.client())
        XCTAssertTrue(retried)
    }

    /// A document that differs is never matched from here: no request, the differences named.
    func test_CHECK006_differingDocumentIsNotMatchedHere() async throws {
        var answers = try F.journeyAnswers()
        answers["GET /v1/movements/\(F.movementId)/documents/\(F.documentId)"] =
            .init(status: 200, body: try F.example("getDocumentCheck.cabinet-alpha-compare"))
        let model = await loaded(answers)
        let content = try readyContent(model)
        XCTAssertEqual(content.verdict, .differs)
        XCTAssertEqual(content.status, "1 detail differs")
        XCTAssertEqual(content.summary, "3 of 4 details match the payment")
        let ok = await model.matchAndClose(api: CheckDocumentStub.client())
        XCTAssertFalse(ok)
        XCTAssertFalse(CheckDocumentStub.requests.contains { $0.method == "POST" })
    }
}
