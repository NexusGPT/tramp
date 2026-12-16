import XCTest
@testable import Tramp

/// MATCHED-020…029: the screen's state object drives the generated client (GET /v1/movements) and
/// handles each answer: the month, a failure, a late answer, the filters.
@MainActor
final class MatchedModelTests: XCTestCase {
    override func setUp() { MatchedStub.reset() }

    private func model(month: String? = nil, entity: String? = nil) -> MatchedModel {
        MatchedModel(api: MatchedStub.client(), entityId: entity, month: month, today: MatchedFixtures.today)
    }

    func test_MATCHED020_loadsTheMonthThroughListMovements() async throws {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON)
        let m = model(month: "2026-11", entity: "ent_aurore01")
        await m.reload()
        let url = try XCTUnwrap(MatchedStub.seen.first)
        XCTAssertEqual(url.path, "/v1/movements")
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        XCTAssertEqual(Set(q.map { "\($0.name)=\($0.value ?? "")" }), ["month=2026-11", "entityId=ent_aurore01"])
        XCTAssertEqual(m.data?.items.count, 7)
        XCTAssertEqual(m.load, .idle)
        XCTAssertEqual(m.pickerMonths.first, "2026-11")
    }

    func test_MATCHED021_noMonthAsksTheCurrentOne() async {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON)
        let m = model()
        await m.reload()
        XCTAssertNil(MatchedStub.seen.first?.query)
        XCTAssertEqual(m.shownMonth, "2026-11")
    }

    func test_MATCHED022_failureShowsTheContractWording() async {
        let m = model()
        await m.reload() // the stub answers 501 not_built
        XCTAssertEqual(m.errorText, "This part of tramp is not built yet.")
        XCTAssertNil(m.data)
    }

    func test_MATCHED023_aFailedNewMonthKeepsTheShownList() async {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON)
        MatchedStub.answer(404, "{\"error\":{\"code\":\"not_found\",\"message\":\"x\"}}")
        let m = model()
        await m.reload()
        await m.show(month: "2026-10")
        XCTAssertEqual(m.data?.month, "2026-11", "the list on screen stays")
        XCTAssertNotNil(m.errorText)
    }

    func test_MATCHED024_monthChangeAsksThatMonthAndClearsTheDay() async {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON)
        MatchedStub.answer(200, MatchedFixtures.json(MatchedFixtures.emptyMonth))
        let m = model()
        await m.reload()
        m.pick(day: "2026-11-10")
        await m.show(month: "2026-12")
        XCTAssertTrue(MatchedStub.seen.last?.query?.contains("month=2026-12") ?? false)
        XCTAssertNil(m.day)
        XCTAssertEqual(m.rows.count, 0)
        XCTAssertEqual(m.pickerMonths.first, "2026-12")
    }

    func test_MATCHED025_sameMonthAsksNothing() async {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON)
        let m = model()
        await m.reload()
        await m.show(month: "2026-11")
        XCTAssertEqual(MatchedStub.seen.count, 1)
    }

    func test_MATCHED026_aLateAnswerForAnOlderRequestIsDropped() async {
        MatchedStub.answer(200, MatchedFixtures.novemberJSON, delay: 0.6)       // first, slow
        MatchedStub.answer(200, MatchedFixtures.json(MatchedFixtures.emptyMonth)) // second, fast
        let m = model()
        async let first: Void = m.reload()
        try? await Task.sleep(nanoseconds: 100_000_000)
        await m.show(month: "2026-12")
        await first
        XCTAssertEqual(m.data?.month, "2026-12")
    }

    func test_MATCHED027_chipTapTwiceGoesBackToAll() {
        let m = MatchedModel(api: MatchedStub.client(), entityId: nil, month: nil, today: MatchedFixtures.today,
                             data: MatchedFixtures.november)
        m.pick(day: "2026-11-10")
        XCTAssertEqual(m.rows.count, 1); XCTAssertTrue(m.isFiltered)
        m.pick(day: "2026-11-10")
        XCTAssertNil(m.day); XCTAssertEqual(m.rows.count, 7)
    }

    func test_MATCHED028_searchOnlyFiltersWhileOpen_closeClearsIt() {
        let m = MatchedModel(api: MatchedStub.client(), entityId: nil, month: nil, today: MatchedFixtures.today,
                             data: MatchedFixtures.november)
        m.query = "lumiere"
        XCTAssertEqual(m.rows.count, 7, "typed words do nothing while the search is closed")
        m.searching = true
        XCTAssertEqual(m.rows.count, 2)
        m.closeSearch()
        XCTAssertEqual(m.query, ""); XCTAssertEqual(m.rows.count, 7)
    }
}
