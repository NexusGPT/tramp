import Foundation
@testable import Tramp

/// A fake tramp service inside the test process: every request the generated client sends is recorded,
/// and answered from a table keyed "METHOD /path". Unknown requests answer 501 `not_built`.
final class CompareStubService: URLProtocol {
    struct Seen: Equatable { let method: String; let path: String; let body: Data? }

    nonisolated(unsafe) static var answers: [String: (Int, Data)] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    /// Delay before each answer, so a second tap lands while the first call is in flight.
    nonisolated(unsafe) static var delay: TimeInterval = 0

    static func reset() { answers = [:]; seen = []; delay = 0 }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [CompareStubService.self]
        return TrampClient(baseURL: URL(string: "http://stub.local")!, urlSession: URLSession(configuration: config),
                           token: { "test-session" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        Self.seen.append(Seen(method: method, path: path, body: Self.body(of: request)))
        let (status, data) = Self.answers["\(method) \(path)"]
            ?? (501, Data(#"{"error":{"code":"not_built","message":"stub"}}"#.utf8))
        let respond = { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        }
        if Self.delay > 0 { DispatchQueue.global().asyncAfter(deadline: .now() + Self.delay, execute: respond) } else { respond() }
    }

    override func stopLoading() {}

    private static func body(of request: URLRequest) -> Data? {
        if let data = request.httpBody { return data }
        guard let stream = request.httpBodyStream else { return nil }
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
