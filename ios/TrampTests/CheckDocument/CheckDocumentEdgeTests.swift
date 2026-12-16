import XCTest
@testable import Tramp

/// CHECK-004, CHECK-005, CHECK-007: the first frame, failed side reads, and dates that are not dates.
@MainActor
final class CheckDocumentEdgeTests: XCTestCase {
    private typealias F = CheckDocumentFixtures

    /// Before any answer the screen is loading, never empty or failed.
    func test_CHECK004_firstFrameIsLoading() {
        let model = CheckDocumentModel(movementId: F.movementId, documentId: F.documentId)
        XCTAssertEqual(model.load, .loading)
    }

    /// The payment and the To do fail: the four details stay, without the account or the Next line.
    func test_CHECK005_sideReadsFailKeepTheDetails() async throws {
        var answers = try F.journeyAnswers(photo: false)
        answers["GET /v1/movements/\(F.movementId)"] = nil
        answers["GET /v1/todo"] = nil
        CheckDocumentStub.reset(answers)
        let model = CheckDocumentModel(movementId: F.movementId, documentId: F.documentId)
        await model.load(api: CheckDocumentStub.client())
        guard case .ready(let content) = model.load else { return XCTFail("not ready: \(model.load)") }
        XCTAssertEqual(content.paidLine, "Paid 17 Oct")
        XCTAssertNil(content.nextLine)
        XCTAssertEqual(content.details.count, 4)
        // The photo link answers 501: no photo, no crash, the card keeps its grey.
        await model.loadPhoto(files: CheckDocumentStub.session())
        XCTAssertNil(model.photo)
    }

    /// The screen goes away mid-read: the cancelled read shows no "offline" error.
    func test_CHECK009_cancelledReadIsNotAFailure() async throws {
        var answers = try F.journeyAnswers()
        let key = "GET /v1/movements/\(F.movementId)/documents/\(F.documentId)"
        answers[key] = .init(status: 200, body: try F.example("getDocumentCheck.garage-nordique-match"), delay: 2)
        CheckDocumentStub.reset(answers)
        let model = CheckDocumentModel(movementId: F.movementId, documentId: F.documentId)
        let task = Task { await model.load(api: CheckDocumentStub.client()) }
        try await Task.sleep(nanoseconds: 200_000_000)
        task.cancel()
        await task.value
        XCTAssertEqual(model.load, .loading)
    }

    /// Dates as the screens write them, whatever the phone's language.
    func test_CHECK007_shortDates() {
        XCTAssertEqual(CheckDocumentDay.short("2026-10-15"), "15 Oct")
        XCTAssertEqual(CheckDocumentDay.short("2026-01-02"), "2 Jan")
        XCTAssertEqual(CheckDocumentDay.short("not a date"), "not a date")
        XCTAssertEqual(CheckDocumentDay.short("2026-13-02"), "2026-13-02")
    }
}
