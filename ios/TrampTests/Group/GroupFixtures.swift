import Foundation
@testable import Tramp

/// The contract's examples of Group (contracts/examples/getGroup.marc.json, getGroup.alone.json,
/// getMe.marc.json), read from the repo, and a fake service that records each request. No request leaves.
enum GroupFixtures {
    static func example(_ name: String) -> Data {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../contracts/examples/\(name).json").standardized
        return (try? Data(contentsOf: url)) ?? Data("{}".utf8)
    }

    static func json(_ name: String) -> String { String(decoding: example(name), as: UTF8.self) }

    // A missing or changed example must fail the test that reads it, never pass on an empty screen.
    static var marc: GetGroupResponse { try! JSONDecoder().decode(GetGroupResponse.self, from: example("getGroup.marc")) }
    static var alone: GetGroupResponse { try! JSONDecoder().decode(GetGroupResponse.self, from: example("getGroup.alone")) }
    static var me: Me { try! JSONDecoder().decode(Me.self, from: example("getMe.marc")) }

    static var shown: GetGroupResponseShown {
        guard case .shown(let s) = marc else { fatalError("getGroup.marc.json is not 'shown'") }
        return s
    }

    /// Long company names: every centre at 40 characters, plus a seven-digit
    /// amount, and two more centres so the legend must wrap.
    static let longNames = ["Centre Médical Aurore, Woluwe-St-Lambert", "Centre Lumen Kiné & Rééducation, Ixelles",
                            "Centre Cobalt Imagerie Médicale Jette 22"]
    static var long: GetGroupResponse {
        var s = shown
        for i in s.entities.indices { s.entities[i].entity.name = longNames[i] }
        s.entities[0].waiting.total = Money(cents: 1_234_567_89)
        s.entities[0].people.append(PersonRef(id: "per_extra0001", name: "Bénédicte Vandermeulen", initials: "BV"))
        var d = s.entities[2]
        d.entity = EntityRef(id: "ent_delta0001", name: "Centre Delta Laboratoire d'Analyses Uccle")
        d.connectionAlert = .init(kind: .mailbox, state: .notConnected, on: nil)
        var e = s.entities[1]
        e.entity = EntityRef(id: "ent_epsilon01", name: "Centre Epsilon Pédiatrie & Famille Forest")
        e.connectionAlert = .init(kind: .bank, state: .expired, on: "2026-11-02")
        s.entities += [d, e]
        return .shown(s)
    }

    /// The month with nothing waiting in any centre.
    static var nothingWaiting: GetGroupResponse {
        var s = shown
        s.waiting = WaitingSummary(count: 0, total: Money(cents: 0), lateCount: 0, oldestPaidOn: nil)
        for i in s.entities.indices {
            s.entities[i].waiting = WaitingSummary(count: 0, total: Money(cents: 0), lateCount: 0, oldestPaidOn: nil)
            s.entities[i].shareOfWaitingPercent = 0
            s.entities[i].paidTwiceCount = 0
            s.entities[i].connectionAlert = nil
        }
        return .shown(s)
    }

    static let exportJSON = """
    {"download":{"url":"https://files.example.invalid/exports/ent_aurore01-2026-11.zip","expiresAt":"2026-11-17T12:00:00+01:00",\
    "fileName":"centre-aurore-2026-11.zip","contentType":"application/zip"},"documents":60,"rows":64}
    """
}

final class GroupStub: URLProtocol {
    struct Answer { let status: Int; let body: Data; let delay: TimeInterval }

    nonisolated(unsafe) static var seen: [URL] = []
    nonisolated(unsafe) static var queue: [Answer] = []

    static func reset() { seen = []; queue = [] }

    static func answer(_ status: Int, _ json: String, delay: TimeInterval = 0) {
        queue.append(Answer(status: status, body: Data(json.utf8), delay: delay))
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [GroupStub.self]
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
