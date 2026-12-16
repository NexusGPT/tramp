import Foundation
import Observation

/// Who is signed in. The token lives in the Keychain only; this object keeps whether one exists
/// and the person's `Me` (role, entities, whether Group shows). Screens read it from the environment:
/// `@Environment(Session.self) private var session`.
@MainActor @Observable
final class Session {
    enum State: Equatable { case signedOut, signedIn }

    private(set) var state: State
    /// Loaded after sign-in; nil until the service answers (or while it is unreachable).
    private(set) var me: Me?
    /// The last failure of loading `me`, for a screen that wants to say why it is empty.
    private(set) var meFailure: APIFailure?

    private let keychain: Keychain
    /// Set by the shell once the client exists (the client needs the session's token first).
    var api: TrampClient?
    /// Set by the shell: runs after each sign-in (asks for notifications, registers the phone).
    var onSignedIn: (() -> Void)?

    init(keychain: Keychain = .session, config: LaunchConfig) {
        self.keychain = keychain
        if let token = config.uiTestSession { keychain.write(token) }
        state = keychain.read() == nil ? .signedOut : .signedIn
    }

    var isSignedIn: Bool { state == .signedIn }
    /// Group appears only with two or more entities (`Me.groupShown`); hidden until `me` is known.
    var groupShown: Bool { me?.groupShown ?? false }

    /// Called by Sign-in and Sign-up with the token of `POST /v1/auth/session` / `POST /v1/organisation`.
    func signIn(token: String) async {
        let status = keychain.write(token)
        guard status == errSecSuccess else {
            meFailure = APIFailure(status: 0, code: "internal", message: "Keychain write failed: \(status)")
            return
        }
        state = .signedIn
        onSignedIn?()
        await loadMe()
    }

    /// Ends the session on the service (best effort), then on the phone.
    func signOut() async {
        if isSignedIn, let api { _ = try? await api.signOut() }
        endLocally()
    }

    /// The service said the session is over (401), or no token is left: forget it, route to sign-in.
    func endLocally() {
        keychain.delete()
        me = nil
        meFailure = nil
        state = .signedOut
    }

    func loadMe() async {
        guard isSignedIn, let api else { return }
        do {
            me = try await api.getMe()
            meFailure = nil
        } catch let failure as APIFailure {
            meFailure = failure
        } catch {
            meFailure = APIFailure(status: 0, code: "internal", message: "\(error)")
        }
    }
}
