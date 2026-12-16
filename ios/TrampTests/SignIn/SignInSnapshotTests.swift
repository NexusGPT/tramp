import SwiftUI
import XCTest
@testable import Tramp

/// SIGNIN-020…039: every state of Sign-in at 390x844, light and dark, reached through the stub service.
/// PNGs go to DS_CAPTURE_DIR (see DSRenderer); the lane copies them to _captures/ios-sign-in/.
@MainActor
final class SignInSnapshotTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private let camille = "camille@centres-example.test"

    /// The screen as the phone shows it: 54 points of status bar above, as drawn.
    private func phone(_ model: SignInModel, height: CGFloat = 844) -> some View {
        SignInScreen(model: model)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .environment(Session(keychain: Keychain(service: "org.tramp.tests.signin", account: "t"),
                                 config: LaunchConfig(apiURL: LaunchConfig.localService, uiTestSession: nil, isUITest: false)))
            .environment(Router())
            .frame(width: 390, height: height)
    }

    @discardableResult
    private func shoot(_ model: SignInModel, _ name: String, height: CGFloat = 844,
                       typeSize: DynamicTypeSize = .large) throws -> [UIImage] {
        try [false, true].map { dark in
            try DSRenderer.snapshot(phone(model, height: height), name: "signin-\(name)-\(dark ? "dark" : "light")",
                                    width: 390, dark: dark, typeSize: typeSize)
        }
    }

    private func codeStep(_ answer: @escaping SignInStubProtocol.Answer, email: String? = nil) async -> (SignInModel, TrampClient) {
        let start = t0.addingTimeInterval(-18) // the code went 18 s ago: "in 0:42", as drawn
        var now = start
        let model = SignInModel(email: email ?? camille, clock: { now })
        let api = SignInStubProtocol.client { call in call.path == "/v1/auth/code" ? (202, "{\"sent\":true}") : answer(call) }
        await model.sendCode(api: api)
        now = t0
        return (model, api)
    }

    func test_SIGNIN020_emailStep() throws {
        let images = try shoot(SignInModel(email: camille, clock: { self.t0 }), "1-email")
        XCTAssertEqual(images[0].size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(images[0].pngData(), images[1].pngData(), "dark mode did not change Sign-in")
    }

    func test_SIGNIN021_emailStepEmpty() throws {
        try shoot(SignInModel(clock: { self.t0 }), "1b-email-empty")
    }

    func test_SIGNIN022_codeStepAsDrawn() async throws {
        let (model, _) = await codeStep { _ in (500, "{}") }
        XCTAssertEqual(model.step, .code)
        model.setCode("482")
        XCTAssertEqual(model.secondsUntilResend(at: t0), 42)
        try shoot(model, "2-code")
    }

    func test_SIGNIN023_wrongCode() async throws {
        let (model, api) = await codeStep { _ in (400, SignInStubProtocol.error("invalid")) }
        model.setCode("111111")
        await model.checkCode(api: api) { _ in XCTFail("signed in on a wrong code") }
        XCTAssertEqual(model.notice, .wrongCode)
        try shoot(model, "3-wrong-code")
    }

    func test_SIGNIN024_lockedAfterFiveWrongCodes() async throws {
        var tries = 0
        let (model, api) = await codeStep { _ in
            tries += 1
            return tries < 5 ? (400, SignInStubProtocol.error("invalid")) : (403, SignInStubProtocol.error("not_allowed", retryAfter: 900))
        }
        for _ in 1...5 {
            model.setCode("000000")
            await model.checkCode(api: api) { _ in XCTFail("signed in while refused") }
        }
        XCTAssertEqual(model.lockMinutesLeft(at: t0), 15)
        try shoot(model, "4-locked")
    }

    func test_SIGNIN025_serviceNotBuilt() async throws {
        let model = SignInModel(email: camille, clock: { self.t0 })
        await model.sendCode(api: SignInStubProtocol.client { _ in (501, SignInStubProtocol.error("not_built")) })
        try shoot(model, "5-not-built")
    }

    func test_SIGNIN026_longAddress() async throws {
        let long = "camille.lefevre-dubois@centre-aurore-example.test" // 47 characters
        let (model, _) = await codeStep({ _ in (500, "{}") }, email: long)
        try shoot(SignInModel(email: long, clock: { self.t0 }), "6a-long-email")
        try shoot(model, "6b-long-code")
    }

    func test_SIGNIN027_largestTextSize() async throws {
        try shoot(SignInModel(email: camille, clock: { self.t0 }), "7a-ax5-email", height: 1400, typeSize: .accessibility5)
        let (model, api) = await codeStep { _ in (400, SignInStubProtocol.error("invalid")) }
        model.setCode("111111")
        await model.checkCode(api: api) { _ in }
        try shoot(model, "7b-ax5-wrong-code", height: 1400, typeSize: .accessibility5)
    }
}
