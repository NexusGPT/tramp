import XCTest
@testable import Tramp

/// TODO-020…TODO-039: To do reads `getTodo` through the generated client, and keeps its four states.
@MainActor
final class ToDoLoaderTests: XCTestCase {
    override func setUp() { StubProtocol.seen = [] }

    func test_TODO020_loadsThroughGetTodo() async throws {
        StubProtocol.answer = .json(200, try ToDoFixtures.data("getTodo.camille"))
        let loader = ToDoLoader()
        XCTAssertEqual(loader.phase, .loading)
        await loader.load(ToDoFixtures.client())
        let request = try XCTUnwrap(StubProtocol.seen.last)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.url?.path, "/v1/todo")
        XCTAssertNil(request.url?.query)
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer test-token")
        XCTAssertEqual(loader.response?.waiting.count, 6)
        XCTAssertEqual(loader.allCount, 6)
        XCTAssertEqual(loader.countsByEntity, ["ent_aurore01": 6])
    }

    func test_TODO021_filterSendsTheEntity() async throws {
        StubProtocol.answer = .json(200, try ToDoFixtures.data("getTodo.camille"))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        await loader.filter("ent_lumen001", api: ToDoFixtures.client())
        XCTAssertEqual(StubProtocol.seen.last?.url?.query, "entityId=ent_lumen001")
        XCTAssertEqual(loader.entityId, "ent_lumen001")
        // The filter row keeps the unfiltered counts.
        XCTAssertEqual(loader.allCount, 6)
    }

    func test_TODO022_notBuiltShowsTheContractWording() async throws {
        StubProtocol.answer = .json(501, Data(#"{"error":{"code":"not_built","message":"stub"}}"#.utf8))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        guard case .failed(let failure) = loader.phase else { return XCTFail("expected failed, saw \(loader.phase)") }
        XCTAssertEqual(failure.wording, "This part of tramp is not built yet.")
    }

    func test_TODO023_offlineKeepsTheLastList() async throws {
        StubProtocol.answer = .json(200, try ToDoFixtures.data("getTodo.camille"))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        StubProtocol.answer = .offline
        await loader.load(ToDoFixtures.client())
        XCTAssertTrue(loader.isOffline)
        XCTAssertEqual(loader.response?.waiting.count, 6, "the last list stays")
        // Back online: the line goes.
        StubProtocol.answer = .json(200, try ToDoFixtures.data("getTodo.camille-after-j1"))
        await loader.load(ToDoFixtures.client())
        XCTAssertFalse(loader.isOffline)
        XCTAssertEqual(loader.response?.waiting.count, 5)
    }

    func test_TODO024_offlineWithNoListShowsOfflineWording() async {
        StubProtocol.answer = .offline
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        guard case .failed(let failure) = loader.phase else { return XCTFail("expected failed") }
        XCTAssertEqual(failure.wording, APIFailure.offlineWording)
    }

    func test_TODO025_serverErrorAfterAListKeepsItWithTheWording() async throws {
        StubProtocol.answer = .json(200, try ToDoFixtures.data("getTodo.camille"))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        StubProtocol.answer = .json(500, Data("not json".utf8))
        await loader.load(ToDoFixtures.client())
        XCTAssertEqual(loader.refreshFailure?.wording, "Something went wrong on our side. Try again.")
        XCTAssertFalse(loader.isOffline)
        XCTAssertNotNil(loader.response)
    }

    func test_TODO026_aMalformedAnswerIsAnError() async {
        StubProtocol.answer = .json(200, Data(#"{"today":"2026-11-17"}"#.utf8))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        guard case .failed(let failure) = loader.phase else { return XCTFail("expected failed") }
        XCTAssertEqual(failure.code, "internal")
    }
}
