import Foundation
import XCTest
@testable import Tramp

/// A fake tramp service for the Ask supplier tests: answers the generated client's real requests with
/// the contract's examples (contracts/examples/*.json) and records every request. Nothing leaves the
/// test process, so no email can be sent.
final class AskStubService: URLProtocol, @unchecked Sendable {
    struct Answer { var status: Int; var body: Data }
    struct Seen { let method: String; let path: String; let body: Data? }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    nonisolated(unsafe) static var delay: TimeInterval = 0
    private static let lock = NSLock()

    static let repoRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    /// The send answer, built from the contract's types (the examples hold no sendRequest file).
    static func sentAnswer(askedDate: String = "2026-11-17", sentAt: String = "2026-11-17T09:31:00+01:00") throws -> Data {
        let request = SupplierRequest(id: "req_gn20261117", openItemId: "oi_gn20261017",
                                      supplierEmail: "invoices@garagenordique.test", fromMailbox: "aurore@centres-example.test",
                                      subject: "Invoice for our payment of €1,731.40", body: "Hello,",
                                      attachmentFileKey: "pdf_gn20261017", sentBy: "per_camille01", sentAt: sentAt)
        let item = OpenItem(id: "oi_gn20261017", entityId: "ent_aurore01", movementId: "mv_gn20261017",
                            state: .waiting, openedOn: "2026-10-17", askedDate: askedDate, remindersSent: 0)
        return try JSONEncoder().encode(SendRequestResponse(request: request, openItem: item))
    }

    static func errorBody(_ code: String) -> Data {
        Data(#"{"error":{"code":"\#(code)","message":"stub"}}"#.utf8)
    }

    /// The default service: the Garage Nordique draft, its payment, and a successful send.
    static func reset() throws {
        lock.withLock {
            seen = []
            delay = 0
        }
        answers = [
            "POST /v1/requests/drafts": Answer(status: 200, body: try example("draftRequest.garage-nordique")),
            "GET /v1/movements/mv_gn20261017": Answer(status: 200, body: try example("getMovement.garage-nordique")),
            "POST /v1/requests": Answer(status: 201, body: try sentAnswer()),
        ]
    }

    static var sends: [Seen] { lock.withLock { seen.filter { $0.method == "POST" && $0.path == "/v1/requests" } } }
    static var drafts: [Seen] { lock.withLock { seen.filter { $0.path == "/v1/requests/drafts" } } }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [AskStubService.self]
        return TrampClient(baseURL: URL(string: "http://ask.stub")!, urlSession: URLSession(configuration: config),
                           token: { "session_test" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "ask.stub" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read)
        Self.lock.withLock { Self.seen.append(Seen(method: method, path: path, body: body)) }
        let answer = Self.answers["\(method) \(path)"] ?? Answer(status: 501, body: Self.errorBody("not_built"))
        let reply = { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: answer.body)
            client?.urlProtocolDidFinishLoading(self)
        }
        if Self.delay > 0 {
            DispatchQueue.global().asyncAfter(deadline: .now() + Self.delay, execute: reply)
        } else {
            reply()
        }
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
