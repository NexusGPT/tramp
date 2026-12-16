import Foundation
import XCTest
@testable import Tramp

/// A fake tramp service for the Bills tests: answers the generated client's real requests with the
/// contract's examples (contracts/examples/*.json) and records each request. Nothing leaves the process.
final class BillsStubService: URLProtocol, @unchecked Sendable {
    struct Answer { var status: Int; var body: Data }
    struct Seen { let method: String; let path: String; let query: String; let body: Data? }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    private static let lock = NSLock()

    static let repoRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func list() throws -> ListBillsResponse {
        try JSONDecoder().decode(ListBillsResponse.self, from: example("listBills.aurore-december"))
    }

    static func errorBody(_ code: String) -> Data {
        Data(#"{"error":{"code":"\#(code)","message":"stub"}}"#.utf8)
    }

    /// The default service: Centre Aurore's December bills, and the Delvaux bill as the added one.
    static func reset() throws {
        lock.withLock { seen = [] }
        answers = [
            "GET /v1/bills": Answer(status: 200, body: try example("listBills.aurore-december")),
            "POST /v1/bills": Answer(status: 201, body: try example("getBill.delvaux-camille-step1")),
        ]
    }

    static func serve(_ list: ListBillsResponse) throws {
        answers["GET /v1/bills"] = Answer(status: 200, body: try JSONEncoder().encode(list))
    }

    static func requests(_ method: String, _ path: String) -> [Seen] {
        lock.withLock { seen.filter { $0.method == method && $0.path == path } }
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [BillsStubService.self]
        return TrampClient(baseURL: URL(string: "http://bills.stub")!, urlSession: URLSession(configuration: config),
                           token: { "session_test" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "bills.stub" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        let body = request.httpBody ?? request.httpBodyStream.map(Self.read)
        Self.lock.withLock {
            Self.seen.append(Seen(method: method, path: path, query: request.url?.query ?? "", body: body))
        }
        var answer = Self.answers["\(method) \(path)"] ?? Answer(status: 501, body: Self.errorBody("not_built"))
        answer.body = Self.narrowed(answer.body, path: path, url: request.url)
        let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                       headerFields: ["Content-Type": "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: answer.body)
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    /// The list route honours `stage=`, as the contract describes it, so a filtered capture shows the filter.
    private static func narrowed(_ body: Data, path: String, url: URL?) -> Data {
        guard path == "/v1/bills", let url, let stage = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?.first(where: { $0.name == "stage" })?.value,
            var list = try? JSONDecoder().decode(ListBillsResponse.self, from: body) else { return body }
        list.items = list.items.filter { $0.stage.rawValue == stage }
        return (try? JSONEncoder().encode(list)) ?? body
    }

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
