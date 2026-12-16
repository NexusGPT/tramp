import Foundation
import XCTest
@testable import Tramp

/// A fake tramp service for the Bill tests: answers the generated client's real requests with the
/// contract's examples (contracts/examples/getBill.*.json) and records every request. Nothing leaves
/// the test process.
final class BillStubService: URLProtocol, @unchecked Sendable {
    struct Answer { var status: Int; var body: Data }
    struct Seen { let method: String; let path: String; let body: Data? }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    nonisolated(unsafe) static var delay: TimeInterval = 0
    private static let lock = NSLock()

    static let repoRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static let delvaux = "bill_dt2026118"
    static var getPath: String { "GET /v1/bills/\(delvaux)" }
    static var approvePath: String { "POST /v1/bills/\(delvaux)/approve" }
    static var rejectPath: String { "POST /v1/bills/\(delvaux)/reject" }
    static var correctPath: String { "PATCH /v1/bills/\(delvaux)" }

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func bill(_ name: String) throws -> BillDetail {
        try JSONDecoder().decode(BillDetail.self, from: example(name))
    }

    static func encode(_ bill: BillDetail) throws -> Data { try JSONEncoder().encode(bill) }

    /// What the service answers Camille after her approval: step 2 is Marc's, she may not give it.
    static func afterCamille() throws -> BillDetail {
        var bill = try bill("getBill.delvaux-marc-step2")
        bill.approval?.youMayApprove = false
        bill.approval?.whyNotYou = .notYourStep
        return bill
    }

    static func rejected() throws -> BillDetail {
        var bill = try bill("getBill.delvaux-camille-step1")
        bill.stage = .rejected
        bill.approval?.currentStep = nil
        bill.approval?.youMayApprove = false
        bill.approval?.whyNotYou = .notInStage
        bill.approval?.steps[0].verdict = .rejected
        let expected = bill.approval?.steps[0].expected
        bill.approval?.steps[0].by = expected
        return bill
    }

    static func errorBody(_ code: String) -> Data {
        Data(#"{"error":{"code":"\#(code)","message":"stub"}}"#.utf8)
    }

    /// The default service: Camille's view of the Delvaux bill, and the answers to her writes.
    static func reset() throws {
        lock.withLock {
            seen = []
            delay = 0
        }
        answers = [
            getPath: Answer(status: 200, body: try example("getBill.delvaux-camille-step1")),
            approvePath: Answer(status: 200, body: try encode(afterCamille())),
            rejectPath: Answer(status: 200, body: try encode(rejected())),
            correctPath: Answer(status: 200, body: try example("getBill.delvaux-camille-step1")),
        ]
    }

    static func requests(_ key: String) -> [Seen] {
        lock.withLock { seen.filter { "\($0.method) \($0.path)" == key } }
    }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [BillStubService.self]
        return TrampClient(baseURL: URL(string: "http://bill.stub")!, urlSession: URLSession(configuration: config),
                           token: { "session_test" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "bill.stub" }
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
