import Foundation
import XCTest
@testable import Tramp

/// A fake tramp service for the Pay tests: answers the generated client's real requests with the
/// contract's examples (contracts/examples/*.json) and records every request. Nothing leaves the test
/// process, so no bank is ever called.
final class PayStubService: URLProtocol, @unchecked Sendable {
    struct Answer { var status: Int; var body: Data }
    struct Seen { let method: String; let path: String }

    nonisolated(unsafe) static var answers: [String: Answer] = [:]
    nonisolated(unsafe) static var seen: [Seen] = []
    nonisolated(unsafe) static var delay: TimeInterval = 0
    private static let lock = NSLock()

    static let billId = "bill_eb5521000"
    static let billPath = "/v1/bills/bill_eb5521000"
    static let orderPath = "/v1/bills/bill_eb5521000/payment-order"

    static let repoRoot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example(_ name: String) throws -> Data {
        try Data(contentsOf: repoRoot.appendingPathComponent("contracts/examples/\(name).json"))
    }

    static func bill(_ name: String = "getBill.elec-benelux-to-pay") throws -> BillDetail {
        try JSONDecoder().decode(BillDetail.self, from: example(name))
    }

    static func errorBody(_ code: String) -> Data {
        Data(#"{"error":{"code":"\#(code)","message":"stub"}}"#.utf8)
    }

    /// The bank refused: the details to copy, built from the contract's types.
    static func refusedAnswer() throws -> Data {
        var answer = try JSONDecoder().decode(CreatePaymentOrderResponse.self, from: example("createPaymentOrder.elec-benelux"))
        answer.paymentOrder.state = .refusedByBank
        answer.paymentOrder.bankLink = nil
        answer.handOff = .copyDetails(.init(kind: "copy_details", beneficiary: "Elec Benelux Energie NV",
                                            iban: "BE62 5100 0754 7060", reference: "+++090/1122/33417+++",
                                            amount: .init(cents: 109218, currency: .eUR)))
        return try JSONEncoder().encode(answer)
    }

    /// The default service: the approved Elec Benelux bill and a bank link on Pay.
    static func reset() throws {
        lock.withLock { seen = []; delay = 0 }
        answers = [
            "GET \(billPath)": Answer(status: 200, body: try example("getBill.elec-benelux-to-pay")),
            "POST \(orderPath)": Answer(status: 201, body: try example("createPaymentOrder.elec-benelux")),
        ]
    }

    static func setBill(_ bill: BillDetail) throws {
        answers["GET /v1/bills/\(bill.billId)"] = Answer(status: 200, body: try JSONEncoder().encode(bill))
    }

    /// Every payment order request that reached the service, for any bill.
    static var orders: [Seen] { lock.withLock { seen.filter { $0.method == "POST" && $0.path.hasSuffix("/payment-order") } } }

    static func client() -> TrampClient {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [PayStubService.self]
        return TrampClient(baseURL: URL(string: "http://pay.stub")!, urlSession: URLSession(configuration: config),
                           token: { "session_test" }, signedOut: {})
    }

    override class func canInit(with request: URLRequest) -> Bool { request.url?.host == "pay.stub" }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? ""
        Self.lock.withLock { Self.seen.append(Seen(method: method, path: path)) }
        let answer = Self.answers["\(method) \(path)"] ?? Answer(status: 501, body: Self.errorBody("not_built"))
        let reply = { [self] in
            let response = HTTPURLResponse(url: request.url!, statusCode: answer.status, httpVersion: nil,
                                           headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: answer.body)
            client?.urlProtocolDidFinishLoading(self)
        }
        let wait = Self.lock.withLock { Self.delay }
        if wait > 0 {
            DispatchQueue.global().asyncAfter(deadline: .now() + wait, execute: reply)
        } else {
            reply()
        }
    }

    override func stopLoading() {}
}
