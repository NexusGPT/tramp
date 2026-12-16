import Foundation
import XCTest
@testable import Tramp

/// The contract examples (contracts/examples/*.json), read from the repository through this file's path.
enum PaymentExamples {
    static var repoRoot: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
    }

    static func data(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func movement() throws -> GetMovementResponse {
        try JSONDecoder().decode(GetMovementResponse.self, from: data("getMovement.garage-nordique"))
    }
}

/// A fake transport under the generated client: records every request, answers from a table.
final class PaymentStub: URLProtocol {
    struct Answer { let status: Int; let body: Data; var delay: TimeInterval = 0 }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var requests: [(method: String, path: String, body: Data?)] = []
    static let lock = NSLock()

    static func reset() { lock.lock(); answers = [:]; requests = []; lock.unlock() }
    static func on(_ method: String, _ path: String, _ status: Int, _ body: Data, delay: TimeInterval = 0) {
        lock.lock(); answers["\(method) \(path)"] = Answer(status: status, body: body, delay: delay); lock.unlock()
    }
    static var log: [(method: String, path: String, body: Data?)] { lock.lock(); defer { lock.unlock() }; return requests }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [PaymentStub.self]
        return TrampClient(baseURL: URL(string: "http://stub.test")!, urlSession: URLSession(configuration: config),
                           token: { "token-under-test" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let method = request.httpMethod ?? "GET", path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read)
        Self.lock.lock()
        Self.requests.append((method, path, body))
        let answer = Self.answers["\(method) \(path)"] ?? Answer(status: 501, body: Data(#"{"error":{"code":"not_built","message":"stub"}}"#.utf8))
        Self.lock.unlock()
        DispatchQueue.global().asyncAfter(deadline: .now() + answer.delay) { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: answer.body)
            client?.urlProtocolDidFinishLoading(self)
        }
    }

    private static func read(_ stream: InputStream) -> Data {
        stream.open(); defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 65_536)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}
