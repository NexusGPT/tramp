import Foundation
import XCTest
@testable import Tramp

/// The contract's example answers (contracts/examples/*.json), read from the repository, and a stub
/// transport so the generated client can be driven without a service.
enum ToDoFixtures {
    static let repo = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func data(_ example: String) throws -> Data {
        try Data(contentsOf: repo.appendingPathComponent("contracts/examples/\(example).json"))
    }

    static func todo(_ example: String = "getTodo.camille") throws -> GetTodoResponse {
        try JSONDecoder().decode(GetTodoResponse.self, from: data(example))
    }

    /// Camille's list with every item and card emptied: the done state.
    static func empty() throws -> GetTodoResponse {
        var t = try todo()
        t.items = []
        t.cards = t.cards.map { TodoCard(kind: $0.kind, count: 0, total: Money(cents: 0), lateCount: 0) }
        t.waiting = WaitingSummary(count: 0, total: Money(cents: 0), lateCount: 0, oldestPaidOn: nil)
        t.matched = MatchedShare(month: t.matched.month, matched: t.matched.total, total: t.matched.total, percent: 100)
        return t
    }

    /// Camille's list over two centres (a fixture of this lane, not a contract example): Centre Lumen
    /// added, and the paid-twice and pair items moved to it. Aurore keeps 4 items, Lumen 2.
    static func twoCentres() throws -> GetTodoResponse {
        var t = try todo()
        let lumen = EntityRef(id: "ent_lumen001", name: "Centre Lumen")
        t.entities.append(lumen)
        t.items = t.items.map { item in
            switch item {
            case .paidTwice(var v): v.entity = lumen; return .paidTwice(v)
            case .pair(var v): v.entity = lumen; return .pair(v)
            default: return item
            }
        }
        return t
    }

    /// A client whose every call is answered by `StubProtocol.answer`.
    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubProtocol.self]
        return TrampClient(baseURL: URL(string: "http://stub.local")!, urlSession: URLSession(configuration: config),
                           token: { "test-token" }, signedOut: {})
    }
}

/// Answers every request with `answer`, and records the requests it saw.
final class StubProtocol: URLProtocol {
    enum Answer { case json(Int, Data), offline }
    nonisolated(unsafe) static var answer: Answer = .offline
    nonisolated(unsafe) static var seen: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.seen.append(request)
        switch Self.answer {
        case .offline:
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
        case .json(let status, let body):
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: body)
            client?.urlProtocolDidFinishLoading(self)
        }
    }

    override func stopLoading() {}
}
