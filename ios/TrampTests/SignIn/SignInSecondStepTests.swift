import SwiftUI
import XCTest
@testable import Tramp

/// SIGNIN-050…069: the openSession answer is a session or a second step (contracts/src/api/auth.ts
/// OpenSessionAnswer, SecondStepAsked). Each answer shape goes through the REAL generated client against the stub;
/// each test reads what the screen says or what the phone sends, and fails when its rule is broken.
@MainActor
final class SignInSecondStepTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private let pending = "pending_0123456789abcdef"

    private func model() -> SignInModel {
        let start = t0
        return SignInModel(email: "camille@centres-example.test", clock: { start },
                           pendingClient: SignInStubProtocol.pendingClient)
    }

    /// The code step after a right email code, answered by `answer` for every later call.
    private func asked(_ firstAnswer: String, then answer: @escaping (SignInStubProtocol.Call) -> (Int, String) = { _ in (500, "{}") })
        async -> (SignInModel, TrampClient, String?) {
        let api = SignInStubProtocol.client { call in
            call.path == "/v1/auth/session" ? (200, firstAnswer) : answer(call)
        }
        let m = model(); m.step = .code
        m.setCode("482913")
        var token: String?
        await m.checkCode(api: api) { token = $0 }
        return (m, api, token)
    }

    private func sessionJSON(_ token: String = "tok_after_second_step_0123") throws -> String {
        try SignInStubProtocol.session().replacingOccurrences(of: "tok_stub_session_0123456789", with: token)
    }

    // MARK: Answer shape 1: a session

    func test_SIGNIN050_aSessionAnswerSignsInWithNoSecondStep() async throws {
        let (m, _, token) = await asked(try SignInStubProtocol.session())
        XCTAssertEqual(token, "tok_stub_session_0123456789")
        XCTAssertNil(m.ask)
        XCTAssertNotEqual(m.step, .secondStep)
    }

    // MARK: Answer shape 2: a second step, one way at a time

    func test_SIGNIN051_authenticatorStepInWordsThenTheCodeFinishesIt() async throws {
        let session = try sessionJSON()
        let (m, api, token) = await asked(SignInStubProtocol.secondStepAsked(["authenticator"])) { call in
            call.path == "/v1/auth/second-step" ? (200, session) : (500, "{}")
        }
        XCTAssertNil(token, "a second step asked opened a session")
        XCTAssertEqual(m.step, .secondStep)
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.lines, ["Type the 6-digit code from your authenticator app."])
        XCTAssertEqual(ask.pendingToken, pending)
        XCTAssertEqual(m.secondCodeKind, .authenticator)
        m.setSecondCode("12 34 56")
        var finished: String?
        await m.checkSecondCode(api: api) { finished = $0 }
        XCTAssertEqual(finished, "tok_after_second_step_0123")
        let call = try XCTUnwrap(SignInStubProtocol.calls.last)
        XCTAssertEqual(call.method, "POST"); XCTAssertEqual(call.path, "/v1/auth/second-step")
        XCTAssertEqual(call.body["kind"] as? String, "authenticator")
        XCTAssertEqual(call.body["code"] as? String, "123456")
        XCTAssertEqual(call.authorization, "Bearer \(pending)")
    }

    func test_SIGNIN052_emailCodeStepInWordsSendsTheCodeThenFinishes() async throws {
        let session = try sessionJSON()
        let (m, api, token) = await asked(SignInStubProtocol.secondStepAsked(["email_code"])) { call in
            switch call.path {
            case "/v1/auth/second-step/email": return (200, "{\"sent\":true}")
            case "/v1/auth/second-step": return (200, session)
            default: return (500, "{}")
            }
        }
        XCTAssertNil(token)
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.lines, ["Or get a 6-digit code by email."])
        XCTAssertTrue(ask.offersEmailCode)
        XCTAssertNil(m.secondCodeKind, "no box before the code is sent")
        await m.sendSecondStepEmail(api: api)
        let sent = try XCTUnwrap(SignInStubProtocol.calls.last)
        XCTAssertEqual(sent.path, "/v1/auth/second-step/email")
        XCTAssertEqual(sent.authorization, "Bearer \(pending)")
        XCTAssertEqual(m.secondCodeKind, .emailCode)
        m.setSecondCode("654321")
        var finished: String?
        await m.checkSecondCode(api: api) { finished = $0 }
        XCTAssertEqual(finished, "tok_after_second_step_0123")
        XCTAssertEqual(SignInStubProtocol.calls.last?.body["kind"] as? String, "email_code")
    }

    func test_SIGNIN053_iphoneStepShowsItsNumberAndWaitsForTheApproval() async throws {
        var state = "{\"state\":\"waiting\"}"
        let (m, api, token) = await asked(SignInStubProtocol.secondStepAsked(["iphone"], approval: true)) { call in
            call.path == "/v1/auth/sign-in-approvals/sap_abc123" ? (200, state) : (500, "{}")
        }
        XCTAssertNil(token)
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.lines, ["Approve this sign-in on your iPhone: pick 42 there."])
        XCTAssertEqual(ask.number, 42)
        XCTAssertTrue(ask.offersIphone)
        var finished: String?
        await m.checkApproval(api: api) { finished = $0 }
        XCTAssertNil(finished)
        XCTAssertEqual(m.approval, .waiting)
        XCTAssertEqual(SignInSecondStepView.words(.waiting), "Not approved yet. Approve it on your iPhone, then try again.")
        let call = try XCTUnwrap(SignInStubProtocol.calls.last)
        XCTAssertEqual(call.method, "GET")
        XCTAssertEqual(call.authorization, "Bearer \(pending)")
        state = "{\"state\":\"approved\",\"token\":\"tok_from_iphone_0123456789\",\"expiresAt\":\"2026-12-17T09:00:00+01:00\"}"
        await m.checkApproval(api: api) { finished = $0 }
        XCTAssertEqual(finished, "tok_from_iphone_0123456789")
        for (json, expected) in [("{\"state\":\"refused\"}", SignInApprovalAnswer.refused), ("{\"state\":\"expired\"}", .expired)] {
            state = json
            var none: String?
            await m.checkApproval(api: api) { none = $0 }
            XCTAssertNil(none)
            XCTAssertEqual(m.approval, expected)
        }
        XCTAssertEqual(SignInSecondStepView.words(.refused), "This sign-in was refused on your iPhone. Start again.")
        XCTAssertEqual(SignInSecondStepView.words(.expired), "The approval request expired. Start again.")
    }

    func test_SIGNIN054_aPasskeyOnlyStepSaysTheAppCannotAndSendsNothing() async throws {
        let (m, api, token) = await asked(SignInStubProtocol.secondStepAsked(["passkey"]))
        XCTAssertNil(token)
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.lines, ["This sign-in asks for a passkey. The tramp app cannot use a passkey yet."])
        XCTAssertFalse(ask.offersEmailCode, "an email code offered that the answer does not allow")
        XCTAssertFalse(ask.phoneCanFinish)
        XCTAssertNil(m.secondCodeKind)
        let before = SignInStubProtocol.calls.count
        await m.sendSecondStepEmail(api: api)
        m.setSecondCode("123456")
        await m.checkSecondCode(api: api) { _ in XCTFail("signed in without a second step") }
        XCTAssertEqual(SignInStubProtocol.calls.count, before, "a passkey-only step sent a request")
    }

    func test_SIGNIN055_aPasskeyStepOffersTheEmailCodeWhenTheAnswerAllowsIt() async throws {
        let (m, _, _) = await asked(SignInStubProtocol.secondStepAsked(["passkey", "email_code"]))
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.lines, ["Or get a 6-digit code by email.",
                                   "The tramp app cannot use a passkey yet: use a code by email instead."])
        XCTAssertTrue(ask.offersEmailCode)
        XCTAssertTrue(ask.phoneCanFinish)
    }

    func test_SIGNIN056_everyWayInOneAnswerInScreenOrder() async throws {
        let (m, _, _) = await asked(SignInStubProtocol.secondStepAsked(["passkey", "email_code", "authenticator", "iphone"],
                                                                      approval: true))
        let ask = try XCTUnwrap(m.ask)
        XCTAssertEqual(ask.ways, [.iphone, .authenticator, .emailCode, .passkey])
        XCTAssertEqual(ask.lines, ["Approve this sign-in on your iPhone: pick 42 there.",
                                   "Type the 6-digit code from your authenticator app.",
                                   "Or get a 6-digit code by email.",
                                   "The tramp app cannot use a passkey yet: use a code by email instead."])
        XCTAssertEqual(m.secondCodeKind, .authenticator)
    }

    func test_SIGNIN057_aWrongSecondCodeSaysSoAndALockLocks() async throws {
        var tries = 0
        let (m, api, _) = await asked(SignInStubProtocol.secondStepAsked(["authenticator"])) { _ in
            tries += 1
            return tries == 1 ? (400, SignInStubProtocol.error("invalid"))
                              : (403, SignInStubProtocol.error("not_allowed", retryAfter: 900))
        }
        m.setSecondCode("000000")
        await m.checkSecondCode(api: api) { _ in XCTFail("a wrong code signed in") }
        XCTAssertEqual(m.notice, .wrongCode)
        XCTAssertEqual(m.secondCode, "")
        m.setSecondCode("111111")
        await m.checkSecondCode(api: api) { _ in XCTFail("a locked sign-in signed in") }
        XCTAssertEqual(m.notice, .locked(until: t0.addingTimeInterval(900)))
    }

    /// The app's own factory: the pending token goes as the bearer of the pending calls, never a session token.
    func test_SIGNIN058_theDefaultPendingClientSignsWithThePendingToken() async throws {
        let session = try sessionJSON()
        URLProtocol.registerClass(SignInStubProtocol.self)
        defer { URLProtocol.unregisterClass(SignInStubProtocol.self) }
        let api = SignInStubProtocol.client { call in
            call.path == "/v1/auth/session" ? (200, SignInStubProtocol.secondStepAsked(["authenticator"])) : (200, session)
        }
        let start = t0
        let m = SignInModel(email: "camille@centres-example.test", clock: { start })  // default pendingClient
        m.step = .code
        m.setCode("482913")
        await m.checkCode(api: api) { _ in XCTFail("signed in before the second step") }
        m.setSecondCode("123456")
        var finished: String?
        await m.checkSecondCode(api: api) { finished = $0 }
        XCTAssertEqual(finished, "tok_after_second_step_0123")
        XCTAssertEqual(SignInStubProtocol.calls.last?.authorization, "Bearer \(pending)")
    }

    func test_SIGNIN059_backDropsTheSecondStep() async throws {
        let (m, _, _) = await asked(SignInStubProtocol.secondStepAsked(["authenticator"]))
        m.setSecondCode("12")
        m.backToEmail()
        XCTAssertEqual(m.step, .email)
        XCTAssertNil(m.ask, "the pending token outlived Back")
        XCTAssertEqual(m.secondCode, "")
    }

    /// For review: the second step screen with every way, and with a passkey alone (light and dark).
    func test_SIGNIN060_secondStepCaptures() async throws {
        for (ways, name) in [(["passkey", "email_code", "authenticator", "iphone"], "every-way"), (["passkey"], "passkey-only")] {
            let (m, _, _) = await asked(SignInStubProtocol.secondStepAsked(ways, approval: ways.contains("iphone")))
            for dark in [false, true] {
                let view = SignInScreen(model: m)
                    .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
                    .environment(Session(keychain: Keychain(service: "org.tramp.tests.signin", account: "t"),
                                         config: LaunchConfig(apiURL: LaunchConfig.localService, uiTestSession: nil, isUITest: false)))
                    .environment(Router())
                    .frame(width: 390, height: 1_000)
                let image = try DSRenderer.snapshot(view, name: "signin-3-second-step-\(name)-\(dark ? "dark" : "light")",
                                                    width: 390, dark: dark)
                XCTAssertEqual(image.size.width, 390)
            }
        }
    }
}
