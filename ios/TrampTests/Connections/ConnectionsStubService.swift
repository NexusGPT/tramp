import Foundation
import XCTest
@testable import Tramp

/// A fake tramp service for the Connections tests: answers the generated client's real requests with the
/// contract's example (contracts/examples/listConnections.group.json) and records each request.
/// Nothing leaves the process; no bank and no mailbox is ever called.
final class ConnectionsStubService: URLProtocol {
    struct Answer { var status: Int; var body: Data }
    struct Seen { let method: String; let path: String; let body: Data? }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    private static let lock = NSLock()

    static let repoRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func list() throws -> ListConnectionsResponse {
        try JSONDecoder().decode(ListConnectionsResponse.self, from: example("listConnections.group"))
    }

    static func errorBody(_ code: String) -> Data {
        Data(#"{"error":{"code":"\#(code)","message":"stub"}}"#.utf8)
    }

    /// A renew or start answer: the connection as it now stands, and the consent page to open.
    static func started(_ connection: ConnectionView, url: String?) throws -> Data {
        // Version 1's answer is the first shape of the union (a bank or mailbox link of one company).
        try JSONEncoder().encode(StartConnectionResponse.variant1(StartConnectionResponseVariant1(
            connection: connection, authorise: url.map { StartConnectionResponseVariant1Authorise(url: $0) })))
    }

    static func reset() throws {
        lock.withLock { seen = [] }
        let list = try list()
        var belfius = list.entities[0].connections[0]
        belfius.state = .connected
        belfius.daysLeft = 90
        answers = [
            "GET /v1/connections": Answer(status: 200, body: try example("listConnections.group")),
            "POST /v1/connections/con_lumenbank/renew": Answer(status: 200, body: try started(belfius, url: "https://consent.example/belfius")),
        ]
    }

    static func serve(_ list: ListConnectionsResponse) throws {
        answers["GET /v1/connections"] = Answer(status: 200, body: try JSONEncoder().encode(list))
    }

    static func requests(_ method: String, _ path: String) -> [Seen] {
        lock.withLock { seen.filter { $0.method == method && $0.path == path } }
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [ConnectionsStubService.self]
        return TrampClient(baseURL: URL(string: "http://connections.stub")!, urlSession: URLSession(configuration: config),
                           token: { "session_test" }, signedOut: {})
    }

    /// 17 Nov 2026, 10:00 in Brussels: the contract's "today".
    static let today: Date = {
        ConnectionsText.instant("2026-11-17T10:00:00+01:00") ?? Date()
    }()

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "connections.stub" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read)
        Self.lock.withLock { Self.seen.append(Seen(method: method, path: path, body: body)) }
        let answer = Self.answers["\(method) \(path)"] ?? Answer(status: 501, body: Self.errorBody("not_built"))
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                       headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: answer.body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    private static func read(_ stream: InputStream) -> Data {
        stream.open(); defer { stream.close() }
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}
