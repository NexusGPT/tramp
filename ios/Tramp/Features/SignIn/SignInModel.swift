import Foundation
import Observation

/// Sign-in's one state object: which step, what is typed, what the service last said. Every call goes
/// through the generated client (`requestCode`, `openSession`, and for a second step `secondStep`,
/// `sendSecondStepCode`, `getSignInApprovalState`); the token goes to the session's closure.
@MainActor @Observable
final class SignInModel {
    enum Step: Equatable { case email, code, secondStep }

    /// The one line under the controls. `locked` carries the end of the lock the service gave.
    enum Notice: Equatable {
        case wrongCode
        case locked(until: Date)
        case failure(String)
    }

    /// Seconds before "Send a new code" can be tapped again. Not in docs/CONSTANTS.md yet: proposed to the
    /// contract lane as SIGN_IN_RESEND_SECONDS (the drawing shows "in 0:42" of a one-minute wait).
    static let resendSeconds: TimeInterval = 60
    static let codeDigits = 6 // C12 SIGN_IN_CODE_DIGITS

    var step: Step = .email
    var email: String
    private(set) var code = ""
    private(set) var busy = false
    private(set) var notice: Notice?
    private(set) var resendAt: Date?
    /// The second step the service asked after a right email code; nil until then.
    private(set) var ask: SignInSecondStepAsk?
    /// Which code the second step's boxes take: the authenticator's, or the emailed one once sent.
    private(set) var secondCodeKind: SignInSecondStepAsk.Way?
    private(set) var secondCode = ""
    /// The iPhone approval's last answer when it did not approve yet.
    private(set) var approval: SignInApprovalAnswer?
    let clock: () -> Date
    /// The client that carries the pending token (contract security scheme "pendingSignIn").
    let pendingClient: (TrampClient, String) -> TrampClient

    init(email: String = "", clock: @escaping () -> Date = Date.init,
         pendingClient: @escaping (TrampClient, String) -> TrampClient = SignInModel.pendingClient) {
        self.email = email
        self.clock = clock
        self.pendingClient = pendingClient
    }

    /// The same service, signing with the pending token alone (no session exists yet).
    nonisolated static func pendingClient(_ api: TrampClient, _ token: String) -> TrampClient {
        TrampClient(baseURL: api.baseURL, token: { nil }, signedOut: {},
                    schemeToken: { $0 == "pendingSignIn" ? token : nil })
    }

    var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    var emailLooksRight: Bool { SignInRules.emailLooksRight(trimmedEmail) }

    var canSendCode: Bool { !busy && emailLooksRight }
    var codeComplete: Bool { code.count == Self.codeDigits }
    var secondCodeComplete: Bool { secondCode.count == Self.codeDigits }

    func isLocked(at now: Date) -> Bool {
        if case .locked(let until) = notice { return until > now }
        return false
    }

    /// Whole minutes left in a lock, rounded up; nil when not locked.
    func lockMinutesLeft(at now: Date) -> Int? {
        guard case .locked(let until) = notice, until > now else { return nil }
        return Int((until.timeIntervalSince(now) / 60).rounded(.up))
    }

    func secondsUntilResend(at now: Date) -> Int {
        guard let resendAt else { return 0 }
        return max(0, Int(resendAt.timeIntervalSince(now).rounded(.up)))
    }

    /// Keeps digits only, at most six (a pasted or autofilled "482 913" still lands). Editing clears a wrong-code line.
    func setCode(_ raw: String) {
        code = String(raw.filter(\.isASCII).filter(\.isNumber).prefix(Self.codeDigits))
        if notice == .wrongCode { notice = nil }
    }

    /// Keeps digits only, at most six, for the second step's code.
    func setSecondCode(_ raw: String) {
        secondCode = String(raw.filter(\.isASCII).filter(\.isNumber).prefix(Self.codeDigits))
        if notice == .wrongCode { notice = nil }
    }

    /// Back to the email: a second step asked is dropped with its pending token (the sign-in starts again).
    func backToEmail() {
        step = .email
        code = ""
        ask = nil
        secondCode = ""
        secondCodeKind = nil
        approval = nil
        if case .locked = notice {} else { notice = nil }
    }

    /// Email step: asks for a code, then shows the code step.
    func sendCode(api: TrampClient) async {
        guard canSendCode else { return }
        if await requestCode(api: api) {
            step = .code
            code = ""
            if case .locked = notice {} else { notice = nil }
        }
    }

    /// Code step: "Send a new code" once the wait is over.
    func resend(api: TrampClient) async {
        guard !busy, secondsUntilResend(at: clock()) == 0 else { return }
        if await requestCode(api: api) { code = "" }
    }

    /// Exchanges the six digits for a session and hands the token to `signIn` (the shell's Session).
    /// The service may instead ask a second step (no session yet): the second step shows, nothing is signed in.
    /// A right code for an email with no organisation (`needs_organisation`) goes to First set-up, code kept.
    func checkCode(api: TrampClient, signIn: (String) async -> Void,
                   needsOrganisation: (_ email: String, _ code: String) -> Void = { _, _ in }) async {
        guard codeComplete, !busy, !isLocked(at: clock()) else { return }
        busy = true
        defer { busy = false }
        do {
            let answer = try await api.openSession(body: OpenSessionBody(email: trimmedEmail, code: code))
            notice = nil
            switch answer {
            case .createOrganisationResponse(let session):
                await signIn(session.token)
            case .variant2(let asked):
                let ask = SignInSecondStepAsk(asked)
                self.ask = ask
                code = ""
                secondCode = ""
                secondCodeKind = ask.ways.contains(.authenticator) ? .authenticator : nil
                approval = nil
                step = .secondStep
            }
        } catch let failure as APIFailure where failure.code == "needs_organisation" {
            notice = nil
            needsOrganisation(trimmedEmail, code)
        } catch let failure as APIFailure {
            code = ""
            notice = SignInRules.notice(for: failure, now: clock())
        } catch {
            code = ""
            notice = .failure(ErrorWording.text(for: "internal"))
        }
    }

    /// "Email me a code": the service emails a second-step code; the boxes then take it.
    func sendSecondStepEmail(api: TrampClient) async {
        guard let ask, ask.offersEmailCode, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            _ = try await pendingClient(api, ask.pendingToken).sendSecondStepCode(body: [:])
            secondCodeKind = .emailCode
            secondCode = ""
            notice = nil
        } catch let failure as APIFailure {
            notice = .failure(failure.wording)
        } catch {
            notice = .failure(ErrorWording.text(for: "internal"))
        }
    }

    /// The six digits of the authenticator or of the emailed code finish the sign-in: the session's token
    /// goes to `signIn`. A wrong code or a lock shows as on the code step.
    func checkSecondCode(api: TrampClient, signIn: (String) async -> Void) async {
        guard let ask, let kind = secondCodeKind, secondCodeComplete, !busy, !isLocked(at: clock()) else { return }
        busy = true
        defer { busy = false }
        let body: V2OpenBody = ["kind": .string(kind == .emailCode ? "email_code" : "authenticator"),
                                "code": .string(secondCode)]
        do {
            let answer = try await pendingClient(api, ask.pendingToken).secondStep(body: body)
            guard case .object(let fields) = answer, case .string(let token)? = fields["token"] else {
                secondCode = ""
                notice = .failure(ErrorWording.text(for: "internal"))
                return
            }
            notice = nil
            await signIn(token)
        } catch let failure as APIFailure {
            secondCode = ""
            notice = SignInRules.notice(for: failure, now: clock())
        } catch {
            secondCode = ""
            notice = .failure(ErrorWording.text(for: "internal"))
        }
    }

    /// "I approved it": asks once whether the iPhone approved; approved opens the session.
    func checkApproval(api: TrampClient, signIn: (String) async -> Void) async {
        guard let ask, ask.offersIphone, let id = ask.approvalId, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let state = SignInApprovalAnswer(try await pendingClient(api, ask.pendingToken).getSignInApprovalState(id: id))
            notice = nil
            if case .approved(let token) = state {
                approval = nil
                await signIn(token)
            } else {
                approval = state
            }
        } catch let failure as APIFailure {
            notice = .failure(failure.wording)
        } catch {
            notice = .failure(ErrorWording.text(for: "internal"))
        }
    }

    private func requestCode(api: TrampClient) async -> Bool {
        busy = true
        defer { busy = false }
        do {
            _ = try await api.requestCode(body: RequestCodeBody(email: trimmedEmail, purpose: .signIn))
            resendAt = clock().addingTimeInterval(Self.resendSeconds)
            return true
        } catch let failure as APIFailure {
            notice = .failure(failure.wording)
        } catch {
            notice = .failure(ErrorWording.text(for: "internal"))
        }
        return false
    }
}
