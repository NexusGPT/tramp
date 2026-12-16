import Foundation
import XCTest
@testable import Tramp

/// tramp's service played from contracts/examples/*.json: the real generated client's requests land here.
final class CheckDocumentStub: URLProtocol {
    struct Answer {
        let status: Int
        let body: Data
        var delay: TimeInterval = 0
    }
    struct Seen { let method: String; let path: String; let body: Data? }

    private static let lock = NSLock()
    nonisolated(unsafe) private static var answers: [String: Answer] = [:]
    nonisolated(unsafe) private static var seen: [Seen] = []

    static func reset(_ table: [String: Answer]) {
        lock.lock(); answers = table; seen = []; lock.unlock()
    }

    static var requests: [Seen] {
        lock.lock(); defer { lock.unlock() }; return seen
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        Self.lock.lock()
        Self.seen.append(Seen(method: method, path: path, body: Self.bodyData(of: request)))
        let answer = Self.answers["\(method) \(path)"]
            ?? Answer(status: 501, body: Data(#"{"error":{"code":"not_built","message":"stub"}}"#.utf8))
        Self.lock.unlock()
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "application/json"])!
        let deliver = { [self] in
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: answer.body)
            client?.urlProtocolDidFinishLoading(self)
        }
        if answer.delay > 0 { DispatchQueue.global().asyncAfter(deadline: .now() + answer.delay, execute: deliver) }
        else { deliver() }
    }

    private static func bodyData(of request: URLRequest) -> Data? {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return nil }
        stream.open(); defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }

    /// A session whose every request goes through this stub (the photo's signed link in tests).
    static func session() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [CheckDocumentStub.self]
        return URLSession(configuration: config)
    }

    /// A generated client whose every call goes through this stub.
    static func client() -> TrampClient {
        TrampClient(baseURL: URL(string: "http://stub.tramp.test")!, urlSession: session(),
                    token: { "session-token" }, signedOut: {})
    }
}

/// The repository's files, read where they live (the simulator shares the Mac's disk).
enum CheckDocumentFixtures {
    static let repo = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repo.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func decode<T: Decodable>(_ type: T.Type, _ name: String) throws -> T {
        try JSONDecoder().decode(T.self, from: example(name))
    }

    /// The photo drawn on the approved screen (mockups/tramp-12-screens.html, `.dcard.pho`).
    static func photo() throws -> Data {
        try Data(contentsOf: repo.appendingPathComponent("mockups/photo/images/inv-b.jpg"))
    }

    static let movementId = "mv_gn20261017"
    static let documentId = "doc_gnphoto001"

    /// Journey 1 step 3 from the contract examples, plus the photo behind the example's signed link.
    static func journeyAnswers(photo: Bool = true) throws -> [String: CheckDocumentStub.Answer] {
        var answers: [String: CheckDocumentStub.Answer] = [
            "GET /v1/movements/\(movementId)/documents/\(documentId)":
                .init(status: 200, body: try example("getDocumentCheck.garage-nordique-match")),
            "GET /v1/movements/\(movementId)": .init(status: 200, body: try example("getMovement.garage-nordique")),
            "GET /v1/todo": .init(status: 200, body: try example("getTodo.camille")),
            "POST /v1/movements/\(movementId)/match": .init(status: 200, body: try example("matchMovement.garage-nordique")),
        ]
        if photo { answers["GET /files/\(documentId)"] = .init(status: 200, body: try self.photo()) }
        return answers
    }
}
