import Foundation
@testable import Tramp

/// A fake tramp service for Sign-up tests: records every request and answers from a per-route table.
/// No request leaves the test process.
final class SignUpStub: URLProtocol {
    struct Seen { let method: String; let path: String; let body: [String: Any]; let auth: String? }
    struct Answer { let status: Int; let body: Data }

    nonisolated(unsafe) static var seen: [Seen] = []
    /// "METHOD /path" → answers, used in order; the last one repeats.
    nonisolated(unsafe) static var answers: [String: [Answer]] = [:]

    static func reset() { seen = []; answers = [:] }

    static func answer(_ route: String, _ status: Int, _ json: String) {
        answers[route, default: []].append(Answer(status: status, body: Data(json.utf8)))
    }

    static func client(token: String? = nil) -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [SignUpStub.self]
        return TrampClient(baseURL: URL(string: "http://stub.invalid")!, urlSession: URLSession(configuration: config),
                           token: { token }, signedOut: {})
    }

    /// The example Me of a one-person company (contracts/examples/getMe.alone.json), read from the repo.
    static var aloneMe: String {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../contracts/examples/getMe.alone.json").standardized
        return (try? String(contentsOf: url, encoding: .utf8)) ?? "{}"
    }

    static func session(token: String) -> String {
        "{\"token\":\"\(token)\",\"expiresAt\":\"2026-11-17T09:00:00+01:00\",\"me\":\(aloneMe)}"
    }

    static func error(_ code: String, fields: String = "", retry: String = "") -> String {
        "{\"error\":{\"code\":\"\(code)\",\"message\":\"stub\"\(fields)\(retry)}}"
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        var data = request.httpBody
        if data == nil, let stream = request.httpBodyStream { data = Self.read(stream) }
        let body = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        Self.seen.append(Seen(method: method, path: path, body: body, auth: request.value(forHTTPHeaderField: "Authorization")))
        let key = method + " " + path
        var queue = Self.answers[key] ?? []
        let answer = queue.first ?? Answer(status: 501, body: Data(Self.error("not_built").utf8))
        if queue.count > 1 { queue.removeFirst(); Self.answers[key] = queue }
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                       headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: answer.body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    private static func read(_ stream: InputStream) -> Data {
        stream.open(); defer { stream.close() }
        var data = Data(); var buffer = [UInt8](repeating: 0, count: 4096)
        while stream.hasBytesAvailable {
            let n = stream.read(&buffer, maxLength: buffer.count)
            if n <= 0 { break }
            data.append(buffer, count: n)
        }
        return data
    }
}
