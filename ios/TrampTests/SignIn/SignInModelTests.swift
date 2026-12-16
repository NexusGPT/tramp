import XCTest
@testable import Tramp

/// SIGNIN-001…019: the screen's state object driving the REAL generated client against a stub service.
@MainActor
final class SignInModelTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)

    private func model(_ email: String = "camille@centres-example.test") -> SignInModel {
        let start = t0
        return SignInModel(email: email, clock: { start })
    }

    func test_SIGNIN001_sendCodePostsTheEmailForSignInAndShowsTheCodeStep() async {
        let api = SignInStubProtocol.client { _ in (202, "{\"sent\":true}") }
        let m = model("  Camille@Centres-Example.test ")
        await m.sendCode(api: api)
        XCTAssertEqual(m.step, .code)
        XCTAssertEqual(SignInStubProtocol.calls.count, 1)
        let call = SignInStubProtocol.calls[0]
        XCTAssertEqual(call.method, "POST"); XCTAssertEqual(call.path, "/v1/auth/code")
        XCTAssertEqual(call.body["email"] as? String, "camille@centres-example.test")
        XCTAssertEqual(call.body["purpose"] as? String, "sign_in")
        XCTAssertEqual(m.secondsUntilResend(at: t0), 60)
        XCTAssertEqual(m.secondsUntilResend(at: t0.addingTimeInterval(18)), 42)
    }

    func test_SIGNIN002_aMalformedEmailSendsNothing() async {
        let api = SignInStubProtocol.client { _ in (202, "{\"sent\":true}") }
        for bad in ["", "camille", "camille@", "@centres.test", "camille@centres", "cam ille@centres.test", "a@b@c.test", "camille@.be"] {
            let m = model(bad)
            XCTAssertFalse(m.canSendCode, bad)
            await m.sendCode(api: api)
            XCTAssertEqual(m.step, .email, bad)
        }
        XCTAssertTrue(SignInStubProtocol.calls.isEmpty)
    }

    func test_SIGNIN003_codeFieldKeepsSixDigitsOnly() {
        let m = model()
        m.setCode("48a2 9-13 77")
        XCTAssertEqual(m.code, "482913")
        XCTAssertTrue(m.codeComplete)
        m.setCode("４８２") // full-width digits are not ASCII: refused
        XCTAssertEqual(m.code, "")
    }

    func test_SIGNIN004_rightCodeOpensASessionAndHandsTheTokenOver() async throws {
        let session = try SignInStubProtocol.session()
        let api = SignInStubProtocol.client { _ in (200, session) }
        let m = model(); m.step = .code
        m.setCode("482913")
        var token: String?
        await m.checkCode(api: api) { token = $0 }
        XCTAssertEqual(token, "tok_stub_session_0123456789")
        let call = try XCTUnwrap(SignInStubProtocol.calls.first)
        XCTAssertEqual(call.path, "/v1/auth/session")
        XCTAssertEqual(call.body["email"] as? String, "camille@centres-example.test")
        XCTAssertEqual(call.body["code"] as? String, "482913")
        XCTAssertNil(m.notice)
    }

    func test_SIGNIN005_wrongCodeShowsTheErrorLineAndClearsTheBoxes() async {
        let api = SignInStubProtocol.client { _ in (400, SignInStubProtocol.error("invalid")) }
        let m = model(); m.step = .code
        m.setCode("111111")
        var token: String?
        await m.checkCode(api: api) { token = $0 }
        XCTAssertNil(token)
        XCTAssertEqual(m.notice, .wrongCode)
        XCTAssertEqual(m.code, "")
        m.setCode("4") // typing again clears the line
        XCTAssertNil(m.notice)
    }

    func test_SIGNIN010_rightCodeForAnEmailWithNoOrganisationOpensSetUpWithTheCode() async {
        let api = SignInStubProtocol.client { _ in (409, SignInStubProtocol.error("needs_organisation")) }
        let m = model(); m.step = .code
        m.setCode("482913")
        var token: String?
        var handed: (String, String)?
        await m.checkCode(api: api, signIn: { token = $0 }, needsOrganisation: { handed = ($0, $1) })
        XCTAssertNil(token)
        XCTAssertEqual(handed?.0, "camille@centres-example.test")
        XCTAssertEqual(handed?.1, "482913")
        XCTAssertNil(m.notice)
        XCTAssertEqual(m.code, "482913") // the code is kept: createOrganisation uses it
    }

    func test_SIGNIN006_fiveWrongCodesShowTheLockAndNoSessionExists() async {
        var tries = 0
        let api = SignInStubProtocol.client { _ in
            tries += 1
            return tries < 5 ? (400, SignInStubProtocol.error("invalid"))
                             : (403, SignInStubProtocol.error("not_allowed", retryAfter: 900))
        }
        let m = model(); m.step = .code
        var token: String?
        for _ in 1...5 {
            m.setCode("000000")
            await m.checkCode(api: api) { token = $0 }
        }
        XCTAssertNil(token)
        XCTAssertEqual(m.notice, .locked(until: t0.addingTimeInterval(900)))
        XCTAssertEqual(m.lockMinutesLeft(at: t0), 15)
        XCTAssertEqual(SignInWording.locked(minutes: 15), "Too many wrong codes. Try again in 15 minutes.")
        // Locked: a sixth code is not even sent.
        m.setCode("482913")
        await m.checkCode(api: api) { token = $0 }
        XCTAssertEqual(SignInStubProtocol.calls.count, 5)
        XCTAssertNil(token)
    }

    func test_SIGNIN007_otherFailuresShowTheContractWording() async {
        let api = SignInStubProtocol.client { _ in (501, SignInStubProtocol.error("not_built")) }
        let m = model()
        await m.sendCode(api: api)
        XCTAssertEqual(m.step, .email)
        XCTAssertEqual(m.notice, .failure("This part of tramp is not built yet."))
    }

    func test_SIGNIN008_resendWaitsForTheCountdown() async {
        var now = t0
        let api = SignInStubProtocol.client { _ in (202, "{\"sent\":true}") }
        let m = SignInModel(email: "camille@centres-example.test", clock: { now })
        await m.sendCode(api: api)
        await m.resend(api: api)
        XCTAssertEqual(SignInStubProtocol.calls.count, 1, "resend before the wait ends sent a code")
        now = t0.addingTimeInterval(61)
        await m.resend(api: api)
        XCTAssertEqual(SignInStubProtocol.calls.count, 2)
        XCTAssertEqual(m.secondsUntilResend(at: now), 60)
    }

    func test_SIGNIN009_backReturnsToTheEmailKeepingIt() async {
        let api = SignInStubProtocol.client { _ in (202, "{\"sent\":true}") }
        let m = model()
        await m.sendCode(api: api)
        m.setCode("48")
        m.backToEmail()
        XCTAssertEqual(m.step, .email)
        XCTAssertEqual(m.code, "")
        XCTAssertEqual(m.email, "camille@centres-example.test")
    }
}
