import Foundation
@testable import Tramp

/// The contract's example of Matched (contracts/examples/listMovements.aurore-november.json), read from
/// the repo, and a fake service that records each request and answers from a queue. No request leaves.
enum MatchedFixtures {
    static let today = "2026-11-17"

    static var novemberJSON: String {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../contracts/examples/listMovements.aurore-november.json").standardized
        return (try? String(contentsOf: url, encoding: .utf8)) ?? "{}"
    }

    static var november: ListMovementsResponse {
        // A missing or changed example must fail the test that reads it, never pass on an empty list.
        try! JSONDecoder().decode(ListMovementsResponse.self, from: Data(novemberJSON.utf8))
    }

    /// The same month with the first supplier's name at 40 characters.
    static var longNames: ListMovementsResponse {
        var r = november
        r.items[0].counterparty = "Delvaux Transport & Logistique BVBA Gent"
        r.items[3].counterparty = "Studio Quartz Architecture & Intérieur S"
        r.items[3].amount = Money(cents: 1_234_567_89)
        return r
    }

    /// A month with no payment yet.
    static var emptyMonth: ListMovementsResponse {
        ListMovementsResponse(month: "2026-12", entity: november.entity,
                              matched: MatchedShare(month: "2026-12", matched: 0, total: 0, percent: nil),
                              missingDays: [], items: [])
    }

    static func json(_ r: ListMovementsResponse) -> String {
        String(decoding: try! JSONEncoder().encode(r), as: UTF8.self)
    }
}

final class MatchedStub: URLProtocol {
    struct Answer { let status: Int; let body: Data; let delay: TimeInterval }

    nonisolated(unsafe) static var seen: [URL] = []
    nonisolated(unsafe) static var queue: [Answer] = []

    static func reset() { seen = []; queue = [] }

    static func answer(_ status: Int, _ json: String, delay: TimeInterval = 0) {
        queue.append(Answer(status: status, body: Data(json.utf8), delay: delay))
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [MatchedStub.self]
        return TrampClient(baseURL: URL(string: "http://stub.invalid")!, urlSession: URLSession(configuration: config),
                           token: { "test-session" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.seen.append(request.url!)
        let answer = Self.queue.isEmpty
            ? Answer(status: 501, body: Data("{\"error\":{\"code\":\"not_built\",\"message\":\"stub\"}}".utf8), delay: 0)
            : Self.queue.removeFirst()
        let send = { [weak self] in
            guard let self else { return }
            let response = HTTPURLResponse(url: self.request.url!, statusCode: answer.status, httpVersion: nil,
                                           headerFields: ["Content-Type": "application/json"])!
            self.client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            self.client?.urlProtocol(self, didLoad: answer.body)
            self.client?.urlProtocolDidFinishLoading(self)
        }
        if answer.delay > 0 { DispatchQueue.global().asyncAfter(deadline: .now() + answer.delay, execute: send) } else { send() }
    }

    override func stopLoading() {}
}
