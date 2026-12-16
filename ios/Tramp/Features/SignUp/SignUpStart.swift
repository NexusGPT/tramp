import Foundation

/// What Sign-in hands to First set-up (lead's ruling, 15 Dec 2026: a new company signs in, and when
/// the code belongs to an email no organisation knows, the app opens First set-up).
/// The shell calls `begin(email:code:)` just before `router.open(.signUp, signedIn: false)`;
/// Sign-up takes it once, at its first frame. Memory only: the one-time code never reaches storage.
@MainActor
enum SignUpStart {
    struct Credentials: Equatable {
        let email: String
        let code: String
    }

    private static var pending: Credentials?

    static func begin(email: String, code: String) {
        pending = Credentials(email: email, code: code)
    }

    /// Returns the waiting credentials and forgets them.
    static func take() -> Credentials? {
        defer { pending = nil }
        return pending
    }
}
