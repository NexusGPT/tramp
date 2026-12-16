import XCTest
@testable import Tramp

/// SIGNIN-040: the screen's state object against a RUNNING tramp service (docs/DIGEST.md "Run commands"),
/// with the shipped URLSession. Runs only when SIGNIN_LIVE_URL is set (TEST_RUNNER_SIGNIN_LIVE_URL on
/// xcodebuild); otherwise skipped. Until api-auth lands, the service answers 501 and the screen must
/// show the contract's "not built" wording and stay on the email step; after, the code step.
@MainActor
final class SignInLiveServiceTests: XCTestCase {
    func test_SIGNIN040_sendCodeAgainstTheRunningService() async throws {
        guard let raw = ProcessInfo.processInfo.environment["SIGNIN_LIVE_URL"], let url = URL(string: raw) else {
            throw XCTSkip("SIGNIN_LIVE_URL not set: no running service to call")
        }
        let api = TrampClient(baseURL: url, token: { nil }, signedOut: {})
        let model = SignInModel(email: "camille@centres-example.test")
        await model.sendCode(api: api)
        switch model.notice {
        case .failure(let words):
            XCTAssertEqual(model.step, .email)
            XCTAssertEqual(words, ErrorWording.text(for: "not_built"), "unexpected failure: \(words)")
        case nil:
            XCTAssertEqual(model.step, .code)
        default:
            XCTFail("unexpected notice \(String(describing: model.notice))")
        }
        print("SIGNIN-040 step=\(model.step) notice=\(String(describing: model.notice))")
    }
}
