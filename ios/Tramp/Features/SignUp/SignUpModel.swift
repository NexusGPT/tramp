import Foundation
import Observation

/// First set-up's one state object: the step shown, the form, and the state of the call in flight.
/// Sign-in has already checked the email and code (`SignUpStart`); this screen calls
/// createOrganisation, then addEntity for a group's other companies, through the generated client only.
@MainActor @Observable
final class SignUpModel {
    enum Step: Int, CaseIterable { case shape, names, person }

    enum Status: Equatable {
        case idle, working
        case failed(String)
        /// The code is wrong, expired or locked, or none was handed over: only Sign-in can get a new one.
        case signInAgain(String)
        /// The organisation exists and the person is signed in, but these entities could not be added.
        case entitiesMissing([String], token: String)
    }

    var step: Step
    var form: SignUpForm
    var status: Status = .idle

    let api: TrampClient
    let makeClient: (String) -> TrampClient
    let signIn: (String) async -> Void

    /// - makeClient: a client carrying the new organisation's token, for the entities added after it.
    /// - signIn: hands the token to the session (`Session.signIn(token:)`); the shell then shows To do.
    init(api: TrampClient, step: Step = .shape, form: SignUpForm = SignUpForm(),
         makeClient: ((String) -> TrampClient)? = nil, signIn: @escaping (String) async -> Void) {
        self.api = api
        self.step = step
        self.form = form
        self.signIn = signIn
        self.makeClient = makeClient ?? { token in
            TrampClient(baseURL: api.baseURL, token: { token }, signedOut: {})
        }
    }

    /// "1 of 3", "2 of 3", "3 of 3".
    var position: Int { step.rawValue + 1 }

    var errorText: String? {
        switch status {
        case .failed(let text), .signInAgain(let text): return text
        default: return nil
        }
    }

    func goBack() {
        guard let previous = Step(rawValue: step.rawValue - 1) else { return }
        status = .idle
        step = previous
    }

    func go(_ next: Step) {
        status = .idle
        step = next
    }

    /// Creates the organisation, adds the group's other entities with the new token, then signs in.
    func create() async {
        guard status != .working, !status.needsSignIn, form.personComplete else { return }
        guard !form.email.isEmpty, !form.code.isEmpty else { return status = .signInAgain(SignUpCopy.signInFirst) }
        status = .working
        // createOrganisation always opens a session (its answer never asks a second step).
        let session: CreateOrganisationResponse
        do {
            session = try await api.createOrganisation(body: form.createBody)
        } catch let failure as APIFailure where Self.isCodeProblem(failure) {
            status = .signInAgain(failure.code == "not_allowed" ? SignUpCopy.codeLocked : SignUpCopy.codeExpired)
            return
        } catch {
            status = .failed(Self.wording(error))
            return
        }
        let missing = await add(form.laterEntities, token: session.token)
        if missing.isEmpty {
            status = .idle
            await signIn(session.token)
        } else {
            status = .entitiesMissing(missing, token: session.token)
        }
    }
}
