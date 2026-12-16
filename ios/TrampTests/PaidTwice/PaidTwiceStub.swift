import Foundation
@testable import Tramp

/// A fake tramp service for Paid twice tests: records every request and answers from a per-route
/// table. No request leaves the test process. Unknown routes answer 501 not_built, like wave 0.
final class PaidTwiceStub: URLProtocol {
    struct Seen { let method: String; let path: String; let query: String?; let body: [String: Any] }
    struct Answer { let status: Int; let body: Data; let delay: TimeInterval }

    nonisolated(unsafe) static var seen: [Seen] = []
    nonisolated(unsafe) static var answers: [String: [Answer]] = [:]

    static func reset() { seen = []; answers = [:] }

    static func answer(_ route: String, _ status: Int, _ json: String, delay: TimeInterval = 0) {
        answers[route, default: []].append(Answer(status: status, body: Data(json.utf8), delay: delay))
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [PaidTwiceStub.self]
        return TrampClient(baseURL: URL(string: "http://stub.invalid")!, urlSession: URLSession(configuration: config),
                           token: { "tok_test" }, signedOut: {})
    }

    /// contracts/examples/<name>.json, read from the repository.
    static func example(_ name: String) -> String {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../contracts/examples/\(name).json").standardized
        return (try? String(contentsOf: url, encoding: .utf8)) ?? "{}"
    }

    /// The example list, decoded: the Lumiere Print pair.
    static var aurore: [DuplicateView] {
        let data = Data(example("listDuplicates.aurore").utf8)
        return (try? JSONDecoder().decode(ListDuplicatesResponse.self, from: data).items) ?? []
    }

    /// The example pair once decided, as decideDuplicate answers it.
    static func decided(_ verdict: String, refund: Bool, id: String = "dup_lp20261112") -> String {
        var text = example("listDuplicates.aurore")
        guard let start = text.range(of: "["), let end = text.range(of: "]", options: .backwards) else { return "{}" }
        text = String(text[start.upperBound..<end.lowerBound])
        return text.replacingOccurrences(of: "\"verdict\": null", with: "\"verdict\": \"\(verdict)\"")
            .replacingOccurrences(of: "\"refundToAsk\": false", with: "\"refundToAsk\": \(refund)")
            .replacingOccurrences(of: "dup_lp20261112", with: id)
    }

    static func error(_ code: String) -> String { "{\"error\":{\"code\":\"\(code)\",\"message\":\"stub\"}}" }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        var data = request.httpBody
        if data == nil, let stream = request.httpBodyStream { data = Self.read(stream) }
        let body = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        Self.seen.append(Seen(method: method, path: path, query: request.url?.query, body: body))
        let key = method + " " + path
        var queue = Self.answers[key] ?? []
        let answer = queue.first ?? Answer(status: 501, body: Data(Self.error("not_built").utf8), delay: 0)
        if queue.count > 1 { queue.removeFirst(); Self.answers[key] = queue }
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
