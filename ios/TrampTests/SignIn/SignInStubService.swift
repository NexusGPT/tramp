import Foundation
@testable import Tramp

/// A fake tramp service under the REAL generated client: every request the client sends is recorded
/// (method, path, JSON body) and answered from `answer`. Nothing leaves the simulator, no email exists.
final class SignInStubProtocol: URLProtocol {
    struct Call {
        let method: String; let path: String; let body: [String: Any]
        /// The Authorization header as sent (nil when none).
        var authorization: String? = nil
    }
    typealias Answer = (Call) -> (status: Int, json: String)

    nonisolated(unsafe) static var calls: [Call] = []
    nonisolated(unsafe) static var answer: Answer = { _ in (500, "{}") }
    private static let lock = NSLock()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let call = Call(method: request.httpMethod ?? "", path: request.url?.path ?? "", body: Self.body(of: request),
                        authorization: request.value(forHTTPHeaderField: "Authorization"))
        Self.lock.lock(); Self.calls.append(call); let answer = Self.answer; Self.lock.unlock()
        let (status, json) = answer(call)
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(json.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    private static func body(of request: URLRequest) -> [String: Any] {
        var data = request.httpBody ?? Data()
        if data.isEmpty, let stream = request.httpBodyStream {
            stream.open(); defer { stream.close() }
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                data.append(buffer, count: n)
            }
        }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }

    /// The generated client on a session that only reaches this stub.
    static func client(_ answer: @escaping Answer) -> TrampClient {
        lock.lock(); calls = []; self.answer = answer; lock.unlock()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [SignInStubProtocol.self]
        return TrampClient(baseURL: URL(string: "http://stub.invalid")!, urlSession: URLSession(configuration: config),
                           token: { nil }, signedOut: {})
    }

    /// A client on this same stub (calls kept) that signs with the pending token as SignInModel.pendingClient does.
    static func pendingClient(_ base: TrampClient, _ token: String) -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [SignInStubProtocol.self]
        return TrampClient(baseURL: base.baseURL, urlSession: URLSession(configuration: config), token: { nil },
                           signedOut: {}, schemeToken: { $0 == "pendingSignIn" ? token : nil })
    }

    /// The contract's SecondStepAsked answer (contracts/src/api/auth.ts) with the given ways.
    static func secondStepAsked(_ ways: [String], approval: Bool = false) -> String {
        let list = ways.map { "\"\($0)\"" }.joined(separator: ",")
        let extra = approval ? ",\"signInApprovalId\":\"sap_abc123\",\"number\":42" : ""
        return "{\"secondStep\":[\(list)],\"pendingToken\":\"pending_0123456789abcdef\"\(extra)}"
    }

    /// The contract's error body (docs/CONTRACT.md "## Errors").
    static func error(_ code: String, retryAfter: Int? = nil) -> String {
        let retry = retryAfter.map { ",\"retryAfterSeconds\":\($0)" } ?? ""
        return "{\"error\":{\"code\":\"\(code)\",\"message\":\"stub\"\(retry)}}"
    }

    /// A session answer built from the contract example of Camille (contracts/examples/getMe.camille.json).
    static func session() throws -> String {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../contracts/examples/getMe.camille.json").standardized
        let me = try String(contentsOf: url, encoding: .utf8)
        return "{\"token\":\"tok_stub_session_0123456789\",\"expiresAt\":\"2026-12-17T09:00:00+01:00\",\"me\":\(me)}"
    }
}
